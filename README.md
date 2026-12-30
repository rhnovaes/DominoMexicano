# Mexican Train · v6

[Open the mobile scorekeeper](https://rhnovaes.github.io/DominoMexicano/)

A double-twelve domino counter for phones. It reads tiles from a single camera frame, keeps a running score and shows the starting double for each of 13 rounds. English and Portuguese are selected from the browser's language preferences, with English as the fallback.

## Play

1. Tap **Start camera** and allow camera access. Hold the phone parallel to the table. Keep all tiles in view and avoid strong reflections.
2. Tap **Count**. Check the outlines and the number of tiles. Double blank scores 60 points.
3. Tap a marked tile to correct or remove it. To include a missed tile, open **Review**, select both sides and tap **Add tile**.
4. Tap **Add round** to record the score and close the camera. The starting double runs from 12|12 down to 0|0.
5. Tap the scoreboard to see the current reading and previous rounds. The total includes only recorded rounds. **New game** clears the scores.

For a home screen shortcut, use **Add to Home Screen** in Safari on iPhone or **Install app** in Chrome on Android. The app caches its interface locally for offline use after successful installation.

## How it works

The detector finds dark dividers and light tile bodies, resolves overlapping candidates, then counts colored pips in each half. Lighting, blur, occlusion and small tiles can affect accuracy. A web worker keeps the interface responsive, with an in-page fallback.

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

## License

[MIT](LICENSE) © Rafael Novaes. Third-party dependencies retain their own licenses.
