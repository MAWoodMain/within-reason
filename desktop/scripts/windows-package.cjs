'use strict';
const fs = require('node:fs');
const path = require('node:path');

// Windows VERSIONINFO uses four unsigned 16-bit fields. Keep the public
// SemVer in package.json for the updater and map the beta to the PE revision.
function windowsVersion(version) {
  const parts = /^(\d+)\.(\d+)\.(\d+)(?:-beta\.([1-9]\d*))?$/.exec(version);
  if (!parts) throw Error('Unsupported Windows release version');
  const fields = parts.slice(1).map(n => Number(n ?? 0));
  if (fields.some(n => n > 65535)) throw Error('Windows version exceeds 16 bits');
  return fields.join('.');
}

function prepareTemplates(source, target) {
  fs.cpSync(source, target, {recursive:true});
  // Preserve the standard NSIS shortcut creation, rename and deletion. Omit
  // optional taskbar pin, Jump List and AppUserModelID plug-in operations.
  for (const [name, expected] of [['include/installer.nsh',7], ['uninstaller.nsh',3]]) {
    const file = path.join(target, name);
    const input = fs.readFileSync(file,'utf8');
    const calls = /^[ \t]*WinShell::(?:SetLnkAUMI|UninstShortcut|UninstAppUserModelId) [^\n]*$/gm;
    const output = input.replace(calls, '');
    if (input.match(calls)?.length !== expected || /WinShell::/i.test(output)) {
      throw Error('NSIS shortcut templates changed. Review the packaged plug-ins.');
    }
    fs.writeFileSync(file, output);
  }
}

async function afterPack({ electronPlatformName, appOutDir, packager }) {
  if (electronPlatformName !== 'win32') return;
  const { NtExecutable, NtExecutableResource, Resource } = require('resedit');
  const nsis = require('app-builder-lib/out/targets/nsis/nsisUtil');
  const info = packager.appInfo;
  const version = windowsVersion(info.version);
  // These builder integration points are covered by inspection of the final
  // installer, uninstaller and both installed binaries on Windows CI.
  info.buildNumber = version.split('.')[3];
  info.buildVersion = version;
  packager.packagerOptions.effectiveOptionComputed = ([, commands]) => {
    const keys = commands.VIAddVersionKey;
    const index = keys.findIndex(key => key.includes(' ProductVersion '));
    if (index < 0 || commands.VIProductVersion !== version) throw Error('Unexpected NSIS version fields');
    keys[index] = keys[index].replace(/ProductVersion .+$/, 'ProductVersion "' + version + '"');
    return false;
  };
  const temp = await packager.info.tempDirManager.createTempDir({prefix:'wr-nsis'});
  prepareTemplates(nsis.nsisTemplatesDir, temp);
  nsis.nsisTemplatesDir = temp;

  // Rely on Windows for its system compiler. Keep Chromium's separate DXC.
  fs.rmSync(path.join(appOutDir, 'd3dcompiler_47.dll'), {force:true});
  const file = path.join(appOutDir, 'resources', 'launcher', 'within-reason-launcher.exe');
  const exe = NtExecutable.from(fs.readFileSync(file));
  const resources = NtExecutableResource.from(exe);
  const lang = 1033;
  const vi = Resource.VersionInfo.create(lang, {fileType:1, fileOS:0x40004}, [{
    lang, codepage:1200, values:{
      ProductName:info.productName, CompanyName:info.companyName,
      FileDescription:'Within Reason game launcher', OriginalFilename:path.basename(file),
      LegalCopyright:info.copyright,
    },
  }]);
  vi.setFileVersion(version, lang);
  vi.setProductVersion(version, lang);
  vi.outputToResourceEntries(resources.entries);
  resources.outputResource(exe);
  fs.writeFileSync(file, Buffer.from(exe.generate()));
}

module.exports = { afterPack, prepareTemplates, windowsVersion };
