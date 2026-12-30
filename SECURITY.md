# Security and privacy

Use the latest release over HTTPS. Grant camera access only to the expected site. The app requests video without audio. It stops camera tracks and clears the frozen frame when the page is hidden, the camera is stopped or a round is saved.

The app stores only the round scores in local storage. Scores are unencrypted, shared by people using the same browser profile, and editable on the device. GitHub Pages projects on the same origin share browser storage. Do not store secrets or personal records here. The service worker caches a fixed list of published files and ignores unrelated requests.

The production build restricts scripts, workers and connections to the same origin. Inline styling is used for the camera overlay and domino layout. The site has no submission endpoint. GitHub Pages controls HTTP response headers and access logging.

Before a release, run `npm ci`, `npm audit`, `npm run typecheck`, `npm test` and `npm run build`. Check camera permissions, backgrounding, offline startup and both languages on a mobile browser.

For a suspected vulnerability, use GitHub private vulnerability reporting if available, or contact the maintainer privately. Do not post private photos, credentials or sensitive reproduction details in public issues.
