# Card Table

Fourteen card games in a mobile-friendly, ad-free browser app. Play Klondike Solitaire, Spider Solitaire, FreeCell, Pyramid, or TriPeaks on your own, or play Blackjack, Go Fish, Old Maid, War, Crazy Eights, Hearts, Gin Rummy, Trash, and Rummy Relay against computer opponents. Each game has a rules guide in the game toolbar. Sound, haptics, and color theme preferences are shared across every game.

The app saves your current deals on this device. You can add it to your home screen and play offline after your first online visit finishes loading. It has no advertising, accounts, analytics, external assets, or backend.

## Development

Run `npm start` from the repository root and open `http://localhost:8080`. The app uses native HTML, CSS, and JavaScript modules. It deploys directly from the `main` branch root on GitHub Pages. When releasing changes to styles or scripts, advance their URL version in the HTML, module imports, and `sw.js` together. Update the service worker cache name and include any new offline assets in its file list.

See [browser smoke tests](tests/README.md) for instructions on checking gameplay, saves, accessibility, and offline play.
