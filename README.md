# Daily Red phone launcher

[Open the launcher](https://knightwik.github.io/dailyred-app/)

This GitHub Pages site hosts a small offline launcher and file checksums. It contains no game, emulator binaries, private install link, or player records. A new device needs its own initial file transfer.

## First use on iPhone

1. Add the launcher to your Home Screen from Safari. Open the new icon.
2. With the PC installer running, open the previous Daily Red app with your record. Update it to v30 or later and tap **Copy transfer** beside Recent matches.
3. Paste into the new Home Screen app and tap **Set up Daily Red**. You can also paste a private installer link without a record.
4. Check the stats, then close and reopen the new icon offline. Keep the old icon until the transfer has been verified.

## Without a tunnel

You can also install or update from Files. Select the web folder from your own matching Daily Red build on the setup page. Select web itself, including game and vendor. In browsers with folder selection, the launcher reads only the listed files, checks each against release.json and installs them locally. No files are uploaded. If you paste a backup or transfer at the same time, the folder supplies the files and the pasted text supplies your stats. The private address is ignored when a folder is selected.

## After setup

Use **Copy backup** under Recent matches and paste the result into a private note. To restore your stats, paste it under **Update or restore**. This backup contains the record, settings and up to ten matches. It excludes the private installer address and the installed files. If device storage is cleared, set up the files again before restoring the record.

Install a new private build through **Update or restore** using the matching local web folder or its new private address. This preserves the existing stats and the Home Screen icon. No running PC or tunnel is needed for ordinary play. Keep the same Pages origin, path and manifest ID.

## Maintenance

Only commit the launcher files here. On each private build change, regenerate release.json from the local installation with the local manifest script. Increment the launcher cache version in sw.js on every release, including checksum updates. The launcher stages files in a new device cache, verifies all hashes, then switches to it. The old cache remains active on download failure. Only the launcher cache is refreshed by the service worker. Keep cache and storage names specific to this app. Other sites on this Pages origin share browser storage.

Never commit personal data, transfer codes, recordings, ROMs, game art, emulator files, or tunnel URLs.
