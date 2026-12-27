# Daily Red

[Open Daily Red](https://knightwik.github.io/dailyred-app/)

The app, emulator, Team calculator and offline updates run from GitHub Pages. No install code, private link or PC connection is required. The game and its artwork are supplied locally and stay on your device.

## iPhone

1. Open the link in Safari. Choose Share → Add to Home Screen, then open the icon.
2. If you already installed the game at this address, open it online once to update. Reopen the same icon if the old launcher is still visible. Keep your site data.
3. If prompted, choose **Open Daily Red file** and select your matching Daily Red build in Files (`dailyred.gba` or `dailyred.gba.gz`). A stock FireRed ROM does not match the app’s memory layout. You can include your local `red.png`, `team-sprites.png` and `team-sprites-shiny.png` in the same selection for artwork. Without them Team shows names, HP, shiny indicators and speed badges.
4. Let the offline download finish. Use **Update app** for later releases. Clearing site data or changing site addresses may require choosing the game file again.

## Play

Today's team follows the local calendar. Replay it anytime, select Random team, or enter a seed. **Retry** replays the current team. **Seed** copies its number.

Open **Team** during a battle to pause and compare damage dealt and taken. Select any party member or opponent. Expand a move for PP, power, effects and rolls. Speed arrows compare your team with the active opponent before move priority. The game keeps speed, audio and touch preferences. It does not maintain battle history, streaks or results.

## Maintaining this release

Serve this folder as static files on localhost. The site runs from a subdirectory on GitHub Pages. Keep the manifest id and scope stable and update the versions in both sw.js and offline.js for every release. Cache names are scoped to the URL path because other apps use this origin. Preserve dr-media, dr-files and dr-install for existing installations. Test an update, a fresh install, a real battle and an offline reload before publishing. Keep personal game files, artwork and saves out of Git.

Based on [amoi-builds/dailyred](https://github.com/amoi-builds/dailyred). See [software credits and licenses](licenses.txt).
