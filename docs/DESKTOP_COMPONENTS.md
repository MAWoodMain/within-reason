# Windows Desktop distribution review

Reviewed on 23 December 2026 against the published 0.2.0-beta.96 x64 NSIS installer from [0e2d01d](https://github.com/MAWoodMain/within-reason/tree/0e2d01d0fb969d112ea647f8b9cd6fbeae927c4c). The update manifest passed the client’s pinned Ed25519 verification. The installer was 129,316,733 bytes with SHA-256 `859cea50d791f4e0276a7c563dd85510cfd3b0e396873f9f3ba8e57d97ba5fd3`. The manifest signature authenticates the download. Windows Authenticode is pending.

## What ships

| Component | Evidence and licensing | Handling |
|---|---|---|
| Within Reason Desktop | Application files in resources/app.asar, drawn from desktop/ under [GPL-2.0-or-later](../LICENSE). The shell uses Electron. | Propose the project-built NSIS installer for signing first. Confirm how SignPath wants the packaged Electron host treated before requesting an inner signature. |
| Within Reason launcher | The embedded Go executable reports Go 1.27.5 and the local launcher module. No external modules were listed. Application code is GPL-2.0-or-later. The [Go runtime](https://go.dev/LICENSE) uses BSD terms. | The new build carries the Go notice. The independent lightweight downloads follow the server build and are outside this initial signing request. |
| Tower Defense | 13 Lua files and pack.json match [source](../mutators/tower-defense) after line-ending normalisation. The launcher also packages generated settings from [the build script](../launcher/scripts/prepare-td.cjs). | Original code is covered by the project licence. BAR, Recoil, game archives and maps are separate installations or downloads. |
| Icon and audio | The PNG in app.asar matches web/public/icon-512.png. The 17 WAVs and one Ogg match the repository byte for byte. The maintainer reports Codex generation without third-party media inputs. See the [synthesis source](../scripts/skyfair-audio/README.md). | Only the [listed media](../desktop/notices/Assets.txt) receive the additional GPL-2.0-or-later grant, limited to rights held. No trademark rights are granted. |
| Electron 45.8.2 | Checked the [official Windows archive and checksums](https://github.com/electron/electron/releases/tag/v45.8.2). All 70 files outside resources/ apart from the customised EXE matched, including every DLL, locale and both root licence notices. | Retain LICENSE.electron.txt (MIT) and LICENSES.chromium.html (component-specific terms). Do not sign upstream DLLs. |
| Runtime libraries | ffmpeg.dll, dxcompiler.dll, d3dcompiler_47.dll, electron_wer.dll, vk_swiftshader.dll and vulkan-1.dll came from that archive. The Chromium notice includes FFmpeg and the DirectX Shader Compiler. | Keep upstream notices and the [matching Electron source](https://github.com/electron/electron/tree/v45.8.2) available. Review the Windows system component separately below. |
| 7za.exe 21.07 | Byte-identical to x64/7za.exe in [7-Zip Extra 21.07](https://github.com/ip7z/7zip/releases/tag/21.07), SHA-256 `b0cfdeaf429f5cc53f85123dd8f5a5feb92c19d31aa34df257edf9a26be05f95`. Its binary notice says LGPL-2.1-or-later. The [7zip-bin 5.2.0](https://www.npmjs.com/package/7zip-bin/v/5.2.0) wrapper has a separate MIT notice. | Retain both notices and the LGPL text. Use upstream 7z2107-src.7z for the matching sources. The launcher invokes the standalone tool. No separate 7z.dll was present. |
| Installer | [electron-builder 26.18.0](https://github.com/electron-userland/electron-builder) (MIT), [NSIS 3](https://nsis.sourceforge.io/License) Unicode installer and uninstaller. Outer archive contains System, UAC, StdUtils, nsDialogs, nsExec, nsis7z and WinShell plug-ins and modern-wizard.bmp. | Keep builder notices. NSIS plug-ins can have individual terms. Do not request separate signatures for these components. The unnecessary elevate.exe in beta.96 is disabled for future packages. |

## Installer plug-ins

All seven DLLs from the outer installer matched the x86 Unicode files in the two electron-builder tool archives byte for byte. Both archives matched the SHA-256 pins in app-builder-lib 26.18.0. This identifies the binaries independently of the licence review.

| Archive | Matched plug-ins | Evidence and outstanding checks |
|---|---|---|
| nsis-3.0.4.1 | System, nsExec, nsDialogs | Standard components of the [NSIS distribution](https://nsis.sourceforge.io/License). |
| nsis-resources-3.4.1 | UAC, StdUtils, nsis7z, WinShell | The [UAC listing](https://nsis.sourceforge.io/UAC_plug-in) identifies zlib terms. The supplied StdUtils header identifies LGPL-2.1-or-later. Match the [nsis7z source](https://nsis.sourceforge.io/Nsis7z_plug-in) to the precise binary before relying on its source offer. |

**WinShell needs particular attention.** The [upstream listing](https://nsis.sourceforge.io/WinShell_plug-in) describes it as freeware. That label alone does not establish OSI-approved terms. The installer uses it to assign the shortcut application ID and clean up shortcuts during uninstall. Obtain the applicable open-source grant or replace those calls and test installation, upgrade and removal before representing the installer as entirely open source.

## Before requesting a Foundation signature

1. Disclose the Electron runtime and NSIS packaging to [SignPath](https://signpath.org/terms). In particular, d3dcompiler_47.dll identifies itself as a Microsoft Windows operating system component. Its distribution with Electron establishes provenance, but does not decide eligibility for the Foundation’s System Libraries exception. Confirm treatment or remove the bundled copy after testing supported Windows versions. Verify the specific NSIS plug-in licences and corresponding source distribution obligations for the chosen build. This inventory is not a legal clearance.
2. Configure artifact rules for the chosen signing scope. The beta.96 Electron host reports product name Within Reason Desktop, numeric file version 0.2.0.96 and product version 0.2.0.0. The Go binary did not report product metadata. If signing inner executables, align their product names and versions and verify the final installer’s metadata before enabling signing. Never submit upstream components individually.
3. Maintain MFA for GitHub and SignPath, review the installation-time data controls and publish the privacy notice. Add provider attribution only once approved. Apply any Windows signatures before computing update digests.
4. Repeat the review when changing runtime, builder, media or bundled tools. The public beta.96 installer is unchanged. New notices and packaging changes first ship on the next manually approved release.

## Repeat the inspection

Use a temporary directory and the signed manifest for the target version. Verify signature, expected platform, size and digest before unpacking. Inspect the outer NSIS archive, extract its app-64.7z payload and inspect app.asar with the locked Electron ASAR tool. Compare the TD files, icon and 7za.exe against their sources. Use go version -m for the launcher and inspect Windows version resources on the final installer and executables. Compare the runtime against Electron’s published SHA-256 list. Check that the packaged notice files are present and the signing scope excludes upstream binaries.
