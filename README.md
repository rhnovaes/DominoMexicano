# Mexican Train · v7.1

[Open the mobile scorekeeper](https://rhnovaes.github.io/MexicanTrain/)

A double-twelve domino counter for phones. It reads tiles from a single camera frame, keeps a running score and shows the starting double for each of 13 rounds. English and Portuguese are selected from the browser's language preferences, with English as the fallback.

## Play

If you won the round, tap **0 points** directly below **Start camera** on the home screen. It saves zero immediately and advances the game without starting the camera. After the last round it opens the final scoreboard.

1. Tap **Start camera** and allow camera access. For best results, hold the phone close to parallel to the table and let the camera focus. Keep all tiles in view and avoid strong reflections.
2. Tap **Count**. Check the outlines and the number of tiles. Double blank scores 60 points.
3. Tap a marked tile to correct or remove it. To include a missed tile, open **Review**, select both sides and tap **Add tile**.
4. Tap **Add round** to record the score and close the camera. The starting double runs from 12|12 down to 0|0.
5. Tap the scoreboard at the top left. Tap **Current** to enter a score without the camera or replace a pending reading. **Add round** saves it and advances to the next double. The editor follows the visible screen as the mobile keyboard opens.
6. To correct any recorded round, tap its row and choose **Save changes**. The total updates immediately. This works after round 13 as well. **Cancel** discards the edit. **New game** clears the scores.

For a home screen shortcut, use **Add to Home Screen** in Safari on iPhone or **Install app** in Chrome on Android. Allow the first online load to finish so the app and its recognition worker can be cached for offline use. To update an existing installation, open the app online, wait for the new files to download, then close and reopen it. Check the version on the camera-off screen. Clearing site data also removes saved scores.

## How it works

The detector averages pixels into a working image of at most 1024 pixels on its longest side. It locates dark dividers and uses a light-body fallback for other tiles. Nearby circular pips look elliptical when viewed at an angle. The detector estimates a local affine transform from their second moments and uses it to correct each tile before resolving overlaps. With too little evidence it keeps the perpendicular estimate.

Only accepted tile patches are sampled at camera resolution. The counter uses local contrast and shape, without a fixed color-to-value table. A single frozen frame avoids combining scores from different camera positions. A web worker keeps the interface responsive, with an in-page fallback. Check readings when tiles are distant, out of focus, obscured by glare or seen at steep angles.

Camera frames stay in memory on the device. Switching away closes the camera and discards the reading. Only recorded scores are saved in browser local storage. There are no accounts, analytics or image uploads. GitHub Pages serves the public files and may log requests. See [Security](SECURITY.md).

## Development

Use Node.js 22 and npm.

```sh
npm ci
npm run dev
npm run typecheck
npm test
npm run build
npm run preview
```

Run development and preview separately on port 5173. Camera access requires a secure context such as HTTPS or localhost. The build generates the static site in `dist/` and a versioned service worker for its assets. Relative URLs support the existing GitHub Pages project path. Keep the repository name and storage key stable to preserve existing links and scores.

## Regression checks

The automated suite uses generated images, including monochrome tiles under shear, touching tiles, dense pip patterns, false seams and duplicates. It also covers score persistence, manual entry, corrections and the 13-round limit. When checking real captures locally, compare the center and both sides of every tile, including blanks. Matching totals can hide offsetting errors. Keep personal images and derived captures outside the repository.

## License

[MIT](LICENSE) © Rafael Novaes. Third-party dependencies retain their own licenses.
