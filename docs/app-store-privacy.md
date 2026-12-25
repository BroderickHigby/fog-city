# App Store privacy answers for Fog City

These are the answers for **App Privacy** in App Store Connect (the privacy label on the App Store page).
They are for the Mac app and for the iPhone and iPad app, App Store edition: the game is inside the app and
online play (multiplayer and the shared leaderboard) is on. (The Mac app from fogcity.fun/mac also gets newer
games from the website, [macos/README.md](../macos/README.md#the-newest-game). The App Store edition has no such code.)

The answers must agree with three other things:

- the two privacy manifests: [macos/PrivacyInfo.xcprivacy](../macos/PrivacyInfo.xcprivacy) and
  [ios/FogCityGame/PrivacyInfo.xcprivacy](../ios/FogCityGame/PrivacyInfo.xcprivacy);
- the [privacy policy](../waterfront/privacy/index.html) (fogcity.fun/privacy/);
- what the game servers keep ([multiplayer](../server/multiplayer/README.md), [leaderboard](../server/leaderboard/README.md)).

[app-privacy.spec-node.mjs](../scripts/qa/apple/app-privacy.spec-node.mjs) (part of `pnpm test:waterfront`) checks
the table below against both manifests. Change this file, the manifests and the policy together.

## Short answers

| Question in App Store Connect | Answer |
|---|---|
| Do you or your third-party partners collect data from this app? | **Yes** |
| Is any of the data used to track the player? | **No** |
| Privacy Policy URL | `https://fogcity.fun/privacy/` |
| User Privacy Choices URL (optional) | `https://fogcity.fun/privacy/#delete` |

## Data types to select

Select these three data types and no others. The three follow-up questions have the same answers for each type.

| Data type | Apple's group | What the game sends | Use | Linked to the player | Used for tracking | Manifest key |
|---|---|---|---|---|---|---|
| User ID | Identifiers | The online account ID that each game server makes. The multiplayer server also makes a public ID from it for other players' games. | App Functionality | Yes | No | `NSPrivacyCollectedDataTypeUserID` |
| Other User Content | User Content | The driver name that the player picks. The reports that the player sends about other drivers: the driver, the reason and where it happened. | App Functionality | Yes | No | `NSPrivacyCollectedDataTypeOtherUserContent` |
| Gameplay Content | User Content | Race results, best times, daily shift totals and ghost runs (the recorded path of the car in a best run). The car's place in the game city while the player is online. The server does not save that place. | App Functionality | Yes | No | `NSPrivacyCollectedDataTypeGameplayContent` |

Notes for the follow-up questions:

- **Use.** Select "App Functionality" only. The data runs multiplayer and the leaderboard, and stops abuse.
  Do not select Analytics, Product Personalization, Advertising or Other Purposes.
- **Linked to the player.** Answer "Yes". The servers keep each item under the online account ID. The game does
  not ask for a real name or an email address, but Apple counts data that is kept with an account ID as linked.
- **Tracking.** Answer "No". The apps have no ads and no analytics. No data goes to a data broker or to
  another company's app or website.

## Data types to leave unselected

| Apple's group | Data types | Why the answer is no |
|---|---|---|
| Contact Info | Name, Email Address, Phone Number, Physical Address, Other | The game asks for none. Email sign-up for the leaderboard is off (`data-email="off"` in `waterfront/index.html`, and the leaderboard server has no mail service). Sign in with Google is off and hidden in the apps. |
| Health and Fitness | Health, Fitness | Not used. |
| Financial Info | Payment Info, Credit Info, Other | The apps have no purchases. |
| Location | Precise Location, Coarse Location | The apps do not read the device's location. The car's place is a place in the game city. The servers use the IP address only to limit requests (see below), not to find a location. |
| Sensitive Info | Sensitive Info | Not used. |
| Contacts | Contacts | Not used. |
| User Content | Emails or Text Messages, Photos or Videos, Audio Data, Customer Support | The game has no typed or voice chat. Fixed messages such as “Hi!” (in a version that offers them) go to the drivers in the room and are not stored. The game's album and progress stay on the device. Support is by email, outside the app. |
| Browsing History, Search History | | Not used. |
| Identifiers | Device ID | The apps read no device or advertising identifier. The account ID is made by the server. |
| Purchases | Purchase History | The apps have no purchases. |
| Usage Data | Product Interaction, Advertising Data, Other Usage Data | The apps send no analytics: the game starts with `analytics=off`, and the apps block the analytics address. |
| Diagnostics | Crash Data, Performance Data, Other Diagnostic Data | The apps send none. The launch record stays on the device unless the player copies it into an email. |
| Other Data | Other Data Types | None. |

**IP address.** Apple's list has no "IP address" type. Both game servers use the IP address to limit how many
requests one address can send. The multiplayer server keeps these counts in memory. The leaderboard server
keeps some of them in its database and deletes each count within two hours. Cloudflare, which runs the servers
for us, keeps standard request logs. This is a judgment: if you prefer the careful answer, also select
"Coarse Location" with "App Functionality", "not linked" and "no tracking". The manifests must then get the same entry.

## Who gets the data

- Daringly Inc, on the two game servers (`fog-city-mp` and `fog-city-board`).
- Cloudflare runs the servers and their databases for us, as a service provider.
- Other players see the driver name, the car, its place in the game city, race results and the public leaderboard.
- The apps contain no third-party SDK. WebKit content rules block every address that is not one of the two servers.

## Account deletion (Guideline 5.1.1(v))

The player deletes both online accounts in the game: **Delete my online data** in the Multiplayer panel or in
the Leaderboard panel. No email and no website visit is needed. The privacy policy says what is deleted
(`https://fogcity.fun/privacy/#delete`).

## Notes for App Review (Guideline 1.2)

The only words of their own that players see from each other are driver names. The game has no typed or voice chat.
In a version that offers fixed messages such as “Hi!”, a player picks one from a short list. For that version, answer
Yes to Messaging and Chat in the age rating (`ios/app-store/page.json`) and name the list in the review notes.

| Apple asks for | Where it is |
|---|---|
| A filter for objectionable content | Both servers check each driver name against a word filter. A new account gets an automatic friendly name. |
| A way to report content, and timely action | **Report** beside each driver name: in the Multiplayer panel (the drivers in the room, and **Drivers online** for the other drivers on the map) and on each fastest-times list. Three reports of a name as offensive reset the name at once. The owner reviews reports within one day and can reset a name or close an account. |
| A way to block abusive users | **Hide** beside each driver name. A reported driver is hidden at once. **Hidden drivers** in the Multiplayer panel shows them again. |
| Published contact information | The support page (`https://fogcity.fun/support/`) and the privacy policy, both in the game menu. |
| Users agree to terms that say there is no tolerance for objectionable content or abusive users | In the apps the game makes no online account until the player agrees to the rules for online play. The question comes when the player chooses **Join the lobby**, **Make a private room** or **Join** in the Multiplayer panel, or **Join the leaderboard** in the Leaderboard panel: the rules, a link to all of them on the support page, **Agree and play online** and **Not now** (`waterfront/online-safety/rules.mjs`). The rules say: "We have no tolerance for offensive names or abuse." |

## When to change these answers

- Email sign-up is turned on: add "Email Address" (linked, App Functionality) here, in both manifests and in the policy.
- Sign in with Google is turned on: review this file, the policy and Guideline 4.8 first.
- The apps start to send analytics or crash reports: add the "Usage Data" or "Diagnostics" types.
- The apps reach another server, or get a third-party SDK: review every answer.
