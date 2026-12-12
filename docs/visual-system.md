# Blog visual system

Updated 2026-12-12

## Visual direction

BlueDog’s Blog pairs a personal journal cover with a quiet reading view. The English motto, the author’s research focus and the blue identity stay in place. The masthead uses the site name alone on all screen sizes. An open book with ivory pages and a cobalt binding accompanies the motto on the homepage.

The previous orbital diagram ran behind text on small screens. Nested cards, numbered rows and a recommendation badge gave the date and labels more emphasis than the article title. The new cover gives type and illustration separate grid areas. Dates recede, titles lead and fine rules separate stories. On small screens the latest writing comes before the full search form and topic index. Search remains available from every regular page in the masthead.

## What moved

The following measurements are distances in CSS pixels from the top of a local Chrome viewport to the first matching element. Both builds used the same articles, light mode, reduced motion, loaded fonts and the top scroll position. The search sample used the default, empty query. These observations describe a snapshot of the design. They do not measure reader preference.

| First visible element | 390 × 844 before | After | 1440 × 960 before | After |
| --- | ---: | ---: | ---: | ---: |
| Home story title | 743 | 528 | 345 | 604 |
| Articles story title | 459 | 404 | 379 | 410 |
| Search result title | 777 | 505 | 737 | 474 |
| Research paper entry | 739 | 534 | 614 | 513 |
| About section index | 598 | 393 | 459 | 332 |

The large cover trades some desktop density for a recognizable identity. At 1440 × 960 the leading story title grows from 16 to 26.64px and all three links fit. On shorter desktops the summary is omitted. At 390 × 844 the leading title grows from 16 to 19.84px and readers see the next story as well. Keep checking real long titles when the featured article changes.

## Typography and surfaces

- Warm paper, navy ink, cobalt links and small orange accents carry across the site. Night mode uses a navy background and lighter text and links. Orange is ornamental.
- Bree Serif identifies the site. Georgia sets the cover and English titles. Songti SC and local CJK serif fallbacks carry the long-form text. Manrope and system sans-serif faces carry controls and metadata.
- The reading measure is at most 840px. Tables, images and code can extend to 980px. Large tables and code scroll inside the article.
- On narrow screens section links keep a minimum 44px target height and can scroll horizontally. The active section keeps its underline independently of pointer hover. Text, cards and lists stay still on hover.
- The shared index uses dates, a title, and a short description. Search filters sit beside results on desktop and collapse into a disclosure on narrow screens. A disjoint year and tag explain the empty state and provide a reset. With JavaScript disabled Hugo provides browsable links. JavaScript runs Pagefind on the production build. If it stalls for five seconds or fails, search switches to the local JSON index for the current page. The alternate index ranks matches differently.

## Motion and interaction

- Once the cover image loads, a single sheet turns from right to left after a 360ms pause. Two Bézier curves trace each edge around a fixed spine. The 1500ms turn uses a temporary canvas over the original WebP. It ends on the original illustration. Click or tap the book, or focus it and press Enter or Space, to replay. Leaving the viewport, hiding the page or enabling reduced motion cancels playback. Without JavaScript or with reduced motion, only the static illustration appears.
- The masthead underline follows the pointer or keyboard focus and returns to the current page on exit. The cover rule draws once. Article arrows and margin marks respond to hover and focus. Chapter markers draw when a heading becomes active. Search gives a brief opacity cue to the first three updated results and keeps the initial list and pagination still. These effects respect reduced motion.
- On a desktop with a fine pointer, movement shifts only the illustration by up to 8px horizontally and 6px vertically. Pointer exit, page hiding and a reduced motion preference cancel this movement. There is no idle loop.
- Theme changes use a 480ms circular reveal in browsers supporting the native View Transitions API. Reduced motion and unsupported browsers change the theme immediately. Repeated clicks cannot let an older callback overwrite the newest theme choice.
- The article outline is a native disclosure by default. On desktops at least 1280px wide the enhanced drawer controls visibility and focus together. Closed panels are inert. Share subviews keep only visible controls in the focus loop.
- Only the latest search request owns the busy and update state, including its delayed animation frame. Initial hydration preserves the scroll position. Keyboard navigation focuses and scrolls the selected result.

## Research and About

The full introduction and social links share the header. The index sticks below the masthead. Two About sections can share a row on desktop, so the active link follows the chosen section within that row. On both pages the last section stays reachable even when it is too short to fill the screen.

Research opens directly on the full bibliography with visible DOIs. Public status wording and the distinctions between publications, preprints and individual drafts remain explicit. Hugo renders the first Works panel. Switching tabs retains the bounded height transition and keyboard controls. The three Research Lighthouse total blocking time measurements each have a 200ms budget.

The disclosure links have two layouts. A static grid is the default for coarse pointers, widths up to 1000px and reduced motion. Other desktops start with a rotating view whose labels can overlap at different depths. Choose “切换到列表” for unoccluded links. The same set of anchors serves both views. Reduced motion leaves the grid in place and omits the switch.

## Illustration source

The built-in image_gen tool isolated the open book from the previous cover illustration. The [transparent 2172 × 724 PNG](../assets/art/open-book.png) is the source for both 480px and 1080px WebP versions generated by Hugo at quality 82. The image is decorative. The author, subject and navigation are accessible as text.

SHA-256 `8fbda255ec2394370ce0514a91351c681e20e9bf19693e825e333b5746968abe`

<details>
<summary>Book illustration edit prompt</summary>

Edit the supplied transparent artwork. The only object in the result must be the same open book at the bottom of the reference image, by itself. Completely remove the leaping dog, orange scarf, stars, orbital curves, dots and all other decoration. Preserve the existing book as exactly as possible: that same front-facing, low, broad open hardcover book with blue binding, center spine facing viewer, layered warm ivory fanned pages waving gently upward in the air at the left and right, fine cobalt lines on the pages, vintage navy-blue woodcut hatching and fine stippling. Keep its iconic elegant curved silhouette and beautiful delicate ink texture. Isolate it on a truly transparent background. Center the entire book vertically and horizontally on a wide landscape canvas. Scale to fill the width with a small transparent margin left and right. No text, letters, people, animals, logos, other objects, orange, stars, orbits, additional pages floating away, glow, halo, floor, background or cast shadow. No cropping of the book or its cover.

</details>

## The 404 island post office

The 404 page is a seeded seven-by-five island game. Each new island changes its paths, bushes, stars, mailbox, optional bone and paired violet portals. Free exploration and a move-budget challenge share the same movement rules. The dog collects three reading stars and then delivers them to the mailbox. A portal jump costs one move and never bounces recursively; a bone gives 50 points and three extra challenge moves, once only. Blocking a bush or boundary does not consume a move. The challenge budget comes from the shortest legal delivery route plus a small margin, without requiring the optional bone. Delivery on the final move wins.

Replay restores the same map; shuffle and the next island create a new one. Later islands add a few bushes while retaining a playable route. Points reward stars, optional detours and efficient delivery. Each mode keeps a best single-island score on the current device; unavailable or corrupted storage falls back to the current session. A terminal result still offers a real current-archive article, and a win also offers the next island. There is no network leaderboard or real-time countdown. The production engine is independently tested for deterministic variety, the actual directed portal graph, optional-bone delivery paths, budgets, scoring, terminal states and malformed maps.

The large blue 404 and the orange paper plane sit alongside a hand-drawn island. The mobile layout brings search and return links above the game. The static illustration and playable tiles share the SVG artwork in `layouts/partials/dog_island.html`. The dog is a game character. The shared masthead remains text only.

Clicking or tapping a square walks a shortest path to it. Selecting a portal means entering it and arriving at the opposite gate. A fresh destination, Escape or a direction key interrupts the current walk. The hint marks one legal step toward delivery, accounting for a reachable bone bonus in challenge mode. Each step still passes through the same scoring and movement rules. Direction keys, WASD and four 44px direction buttons remain available. Hops, gate transitions, star flights and delivery feedback finish on their own. Reduced motion or a hidden page cancels animation. Home, Articles, GET search, skip-game navigation and three article links work without JavaScript.

## Whole-page translation

The header offers three concise choices: 中文, English and Deutsch, with a check on the current language. English and German open the current public page in [Google Translate's website translation service](https://support.google.com/translate/answer/2534559?hl=en), in a new tab so the source stays available. Choosing the current language closes the menu without loading it again. Keyboard users can use Tab, arrow keys, Home, End and Escape. The translated proxy marks its actual English or German state. These are automatic translations rather than independently reviewed language editions or alternate SEO pages.

Native links work without JavaScript. Enhancement preserves the current search query and section fragment, excludes the provider's own `_x_tr_*` parameters and keeps the public canonical origin. The site does not load a translation widget or contact Google until the reader chooses a translated version. Preformatted source code is marked `translate="no"` in server-rendered HTML; code, keyboard labels and math are also protected during enhancement.

## Release integrations

Both link-check workflows pin Lychee v0.24.2 and resolve root-relative links against the absolute generated `public` directory; both use Hugo 0.157.0. Anchored remapping sends same-origin absolute URLs to that same local build, so a new page or asset is checked before deployment rather than requested from the previous live release. The remap argument is single-quoted to retain the literal `$1` capture through the action's shell parsing. The configuration keeps `verbose = "info"`; boolean verbosity is rejected by that version. Local offline fixtures verify the repaired configuration, root-relative assets and missing-link failure behavior. The Safari mask icon has a real monochrome SVG asset. Historical article links are repaired at their source: moved official resources use verified replacements, while unavailable historical references remain explicitly identified as non-clickable original addresses. DOI values remain visible, and article titles link to their publication records. Bot protection or third-party certificate failures remain distinguishable from missing local files and are not silently accepted.

The Pages release gate reads Lychee's full JSON report. It logs a warning for HTTP 504 on the three exact T/CECC records verified outside the GitHub runner. Other link errors, timeouts and incomplete reports still block deployment. The scheduled and manual Link Check workflow continues to check those records under the shared strict configuration.

IndexNow notification runs after a successful Pages deployment, using the sitemap artifact from that same build. The script validates host, key, key-file scope and public key contents before sending. It preserves response bodies on errors and returns nonzero for rejected or unsuccessful submissions. HTTP 200 means received; HTTP 202 means received with key validation pending. Neither confirms crawling or indexing. A new public verification file is used while the older file remains available. The endpoint is an [official participating IndexNow endpoint](https://www.indexnow.org/faq), with no silent fallback after failure.

The 2026-10-14 link maintenance uses the stable VIP journal catalogue for its matching publication record, avoiding expiring signed detail URLs. The retired portknocking domain is retained as historical text because its content has changed; the live reference points to the fwknop author's official tutorial. The LinkedIn URL remains in configuration with `disabled = true` while public access cannot be verified (HTTP 999); disabled entries are omitted from both social controls and structured identity data. The deployment link audit is blocking, with the original accepted status codes and exclusion rules preserved.

Link audits use bounded global/per-host concurrency and a shared job queue across the two workflows, so they do not simultaneously flood the same translation or source service. Temporary HTTP errors remain failures. CNCF references use the official rendered version of the same v2 whitepaper, whose edit link identifies the original Markdown source.

## Editable cover masters

The source masters are `static/branding/cover-analysis.svg`, `cover-guide.svg` and `cover-reading.svg`. Shared geometry and colors are in `static/branding/cover-system.json`.

The Canva design ID is `DAHX8r0FPgk`. Open it through your Canva account. Access and sharing permissions were not changed. The editable import source is `design/cover-masters/BlueDog-Cover-Masters.pptx`, with three 1200 x 630 pages. Text and line diagrams remain separate objects. This is a reusable design document, not an organization Brand Template with autofill fields.

- Original analysis: trust boundaries and evidence nodes.
- Field guide: connected steps.
- Reading and translation: source pages and marginal notes, with distinct published labels.
- Replace title, date, topic, author and archive ID with verified metadata. Placeholders in the masters are intentional.
- Keep titles complete. Long titles use the full text width and omit the illustration before reducing type size. The generator fails instead of cropping an unreasonable title.
- Existing article-specific covers retain precedence. Generated cards provide the fallback.
- CI installs Noto CJK fonts. Missing Chinese glyph support is a build failure rather than a silent Latin-only fallback.

The editable PPTX can be rebuilt with `scripts/generate_cover_masters.mjs` using the active artifact-tool presentation runtime. Set BLOG_ROOT, PRESENTATION_SKILL_DIR, RUNTIME_PYTHON and RUNTIME_NODE_MODULES to that runtime's documented paths. Run a private copy beside a node_modules link to the supplied runtime. The script preserves an existing final PPTX, so move the old final to a private rollback directory before creating a new revision. Inspect all three page renders before importing a revised copy into Canva.

## Checks before release

Run `npm run build`, `node scripts/check_interaction_states.cjs` and `python3 scripts/check_cover_system.py`. Start the preview with `python3 scripts/preview_blog.py --directory public --port 8767`. Use the following checks in another terminal.

```sh
node scripts/check_journal_motion.cjs --base-url http://127.0.0.1:8767 --output-dir /path/to/private/motion-qa --playwright-module /path/to/installed/playwright
node scripts/check_journal.cjs --base-url http://127.0.0.1:8767 --output-dir /path/to/private/journal-qa --playwright-module /path/to/installed/playwright
node scripts/check_visual_system.cjs --base-url http://127.0.0.1:8767 --output-dir /path/to/private/qa --playwright-module /path/to/installed/playwright
node scripts/check_home_composition.cjs --base-url http://127.0.0.1:8767 --output-dir /path/to/private/home-qa --playwright-module /path/to/installed/playwright
node scripts/check_not_found.cjs --probe-missing --base-url http://127.0.0.1:8767 --output-dir /path/to/private/404-qa --playwright-module /path/to/installed/playwright
node scripts/check_not_found_engine.cjs
node scripts/check_language_switch.cjs --base-url http://127.0.0.1:8767 --output-dir /path/to/private/language-qa --playwright-module /path/to/installed/playwright
python3 scripts/check_release_integrations.py
python3 scripts/check_research_performance.py --reports-dir .lighthouseci
node scripts/check_research_interactions.cjs --base-url http://127.0.0.1:8767 --output-dir /path/to/private/research-qa --playwright-module /path/to/installed/playwright
```

The motion check samples painted pixels on both sides of the spine, compares layout during and after the turn and rejects a leftover canvas. It also exercises touch, keyboard and pointer input, live reduced motion changes, search results and chapter cues.

The journal check covers four widths and two themes, the illustration, year navigation, taxonomy counts, About links, article outline clicks, empty filters, no-script fallback, delayed hydration, typing during script loading, a stalled Pagefind import and the research view switch. It must reject a deliberately displaced first story.

The visual check covers Home, Articles, About, Research, Search and two representative articles at 1440px and 390px, light and dark themes. It checks overflow, heading fit, readable section navigation, first-article placement, reduced motion, Research shelf width, TOC focus across viewport changes, share subview focus, Works tabs and search success/empty states. It also checks local code-block scrolling and mobile share-panel bounds. Cold-load cases delay enhancement by 0, 250 and 1000ms; the mobile homepage must remain usable with JavaScript disabled. Its unreadable-navigation negative control must be rejected. The original home composition test checks eleven viewports in both themes and rejects the old underscaled composition.

The cover regression check renders in a private temporary directory. It validates complete titles, long Chinese and unbroken English fallbacks, deterministic regeneration, all 40 current social-card dimensions and three editable PPTX pages. Excessive titles and missing CJK glyph support must fail explicitly.

Keep the production CSS gzip budget at 70,000 bytes and the search HTML budget at 100,000 bytes. Build and automated checks do not establish aesthetic approval, field performance or customer acceptance. Inspect fresh desktop, mobile and dark screenshots. Review the staged diff and exclude unrelated local edits before pushing.
