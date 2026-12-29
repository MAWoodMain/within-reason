# Desktop update releases

Website releases check for updates and download them automatically. By default they install a verified download on normal exit. The first upgrade from a download-only client requires one last Install and quit. The update client runs only in packaged Windows builds and Linux AppImages launched from their executable path. It uses a public HTTPS feed and a pinned Ed25519 public key embedded at build time. Neither the selected lobby nor the lightweight launcher can change these settings. Generic builds without both settings cannot update themselves.

## Website release channel

Normal pushes build the server with the last approved Desktop. They do not request signing. Before the first archived release, the workflow accepts only the existing beta.96 feed with its pinned digest. Later builds use the highest numbered published desktop-0.2.0-beta.N GitHub prerelease and verify the signature, version, channel URLs, sizes and SHA-256 digests. A failed check stops image publication. No private release key is available to the server job.

### Check the launcher inside Desktop

After packaging on each native runner, run `node desktop/scripts/check-helper.cjs --native` from the repository root with 7-Zip (`7z`) on PATH. The check reads the launcher inside the Linux AppImage or the Windows NSIS installer's nested app-64.7z. Its bytes must match the unpacked helper tested by the runner. The embedded metadata must match the helper's `client-info` output, meet every [managed map minimum](../launcher/internal/launch/map-capabilities.json) and include independent settings profiles. A failure stops the new build before signing. Desktop's release number and the standalone launcher in the server image cannot establish which features the bundled helper supports.

After verifying the signed downloads, the Docker job inspects both helpers without executing them. A newly approved release must pass the same minimums. On ordinary server pushes, a feature gap raises a workflow warning and the verified feed stays available for existing clients. Older helpers may only have a launcher version in their User-Agent string. The warning treats all features without metadata as unconfirmed. Review the missing capabilities and approve a new Desktop when needed. Invalid signatures, digest mismatches or unreadable installer archives still stop publication.

### Approve a new Desktop

1. Review the intended master commit, including installer contents, workflow edits and [component provenance](DESKTOP_COMPONENTS.md). Check native build tests. Use MFA for GitHub and any signing provider.
2. Sign in as [MAWoodMain](https://github.com/MAWoodMain). In [Build and Push Docker Image to GHCR](https://github.com/MAWoodMain/within-reason/actions/workflows/docker.yml), select Run workflow on master. Paste the full 40-character master commit SHA into approve_desktop_sha and run it to approve signing and publication for that revision. Leave the field empty for a server-only build.
3. After the native jobs pass, select Review deployments on that run, verify the commit and checks, then approve desktop-release. Only MAWoodMain can approve. Waiting for that decision does not block server builds. The workflow rejects other accounts, refs, stale commits and attempts to reuse an approval by rerunning a signing job. A failed signing attempt requires a fresh dispatch. The Docker workflow run number plus one sets the beta number, so gaps are expected. When changing the release series, update the version in desktop/package.json, the release selection pattern and the publication workflow together.
4. Check the GitHub prerelease with its matching source tag and the image build. If only the server build failed after archiving, dispatch a server-only run. Verify the public /desktop/update.json and both downloads after the idle deployment. Schedule the next approval before the signed feed expires in 90 days. The procedure does not issue an Authenticode signature or replace the Foundation’s manual signing approval.

The desktop-release environment must allow only the master branch. Its DESKTOP_UPDATE_SIGNING_KEY secret holds the base64 encoding of the private PEM. Only the separate signing step uses it, after both native smoke tests and checksum checks pass. The step checks that the public key matches the pin. The image contains the signed manifest and both installers together. PR builds and ordinary local builds have no update channel. The environment requires MAWoodMain review even on older workflows, with administrator bypass disabled. Never approve an obsolete run. Keep the private backup outside the repository and build context.

Older Desktop builds without a pinned key require a one-time manual install from the website. The feed becomes available when the new image is running. During a rollout a download from an older manifest can fail. Check again to fetch the current manifest.

## Configure a separate build

1. Keep the Ed25519 release signing key in restricted storage outside the repository, app and build environment. The signing utility accepts an unencrypted PEM stream on standard input, so use an isolated signing environment and a secure key source. It never needs the lobby's credentials.
2. On the signing host, derive the public key with the command below. Only its single output line belongs in the build variable DESKTOP_UPDATE_KEY.

```sh
node desktop/scripts/update-sign.cjs --public-key < "$PRIVATE_KEY_FILE"
```

3. Set DESKTOP_UPDATE_URL to the permanent public HTTPS URL of the channel's JSON feed. Provide both values to the desktop packaging command for each platform. Use different feeds for beta and stable builds. An unsigned development package does not join an update channel automatically.
4. Set the desktop package version to X.Y.Z or X.Y.Z-beta.N where N starts at 1. Use a new version for every release. Complete native Windows and Linux smoke tests before signing. If using Windows code signing, apply it before hashing the installer. Feed verification is separate from OS publisher checks.

## Sign and publish

Place the final Windows installer and Linux AppImage on the signing host. Verify build provenance and version on both. Use immutable public HTTPS download locations for the two files. The installer maximum is 512 MiB per platform.

```sh
node desktop/scripts/update-sign.cjs "$VERSION" \
  "$WINDOWS_EXE" "$WINDOWS_PUBLIC_URL" \
  "$LINUX_APPIMAGE" "$LINUX_PUBLIC_URL" \
  < "$PRIVATE_KEY_FILE" > candidate.json
```

The tool signs the exact metadata bytes, including the intended application, version, expiry, platform, URLs, sizes and SHA-256 installer digests. Publish the two unchanged installers first. Verify downloads and perform an upgrade from the previous build on a staging channel. Publish the JSON feed atomically last. Allow only HTTPS redirects and avoid authenticated assets, expiring download links and long-lived caching of the feed. Re-sign metadata before its 90-day expiry even if the version remains current. If changing signing keys, distribute a bridge release containing the replacement public key and feed URL through the existing signed channel before retiring that channel.

## Player experience and recovery

Automatic downloads are enabled by default for configured releases. Desktop checks at startup and every six hours. Settings → Desktop preferences lets players disable installation on exit separately from automatic checks, or check manually. Turning off automatic checks also disables automatic installation. Update ready opens the installation controls. Scheduled checks wait for gameplay to end. A download that has already begun can finish during play. Installation is blocked while launching or playing. Desktop verifies the downloaded size and digest before staging and again at installation. Altered, expired or non-newer releases cannot replace the running version. Loss of connectivity leaves the current app playable.

On normal quit Desktop skips installation if a game or engine transfer is active or the download is incomplete. It does not restart itself. Windows runs the per-user NSIS installer silently with /S --updated. Explicit Install and quit uses the interactive installer. Keep the last known good Windows installer available for manual recovery. Linux writes a verified replacement next to the running AppImage, preserves the old version as a hard link with a unique .previous- suffix and atomically replaces the original path. The directory must be writable and support hard links. Reopen the same AppImage path after Desktop exits. If startup fails, close Desktop and move the previous copy back into place. Desktop retains the latest automatic backup and rotates it after the next successful automatic replacement. Remove manual backups once satisfied. For a fleet-wide rollback, rebuild the known-good code with a higher version and sign it as a new release.

Run the desktop tests with npm test from the desktop directory. Test fixtures use ephemeral keys, temporary directories and simulated downloads. On Linux, npm run test:upgrade builds two temporary AppImages, downloads a signed update over loopback HTTPS, installs it on normal exit, checks the backup and reopens the upgraded build. It needs a graphical session and OpenSSL. No production feed, release signing material or installed game is needed.
