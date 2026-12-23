# Philadelphia event sources

Dec 19, 2026 · @bigolehealz

This is the original research. The Status columns were added on Dec 22, 2026 and follow the table in
[the worker’s README](../apps/worker/README.md), which describes each importer.

Start Philadelphia with Ticketmaster, the city’s own calendar API, a generic JSON-LD crawler over a seed list of venue sites, and the Free Library feed. Those four need no scraping permission questions. Eventbrite, DICE and Luma city pages add the community and nightlife layer, but their terms are the main risk. The biggest single prize is Visit Philadelphia’s new Arts Event Finder (180+ arts venues), which has no public feed, so ask them for one.

## Ranked source list

Build order follows the rank: tier 1 first, tier 3 only after a decision on terms of service. Event counts are what I saw on the page today, not totals.

| Rank | Source | How we get it | What it covers | Effort | Risk | Status |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | Ticketmaster Discovery API | Official API, free key (already in the plan) | Arenas, stadium sports, Live Nation venues such as The Fillmore and The Met | Low | Low | Built, waiting for a key ([#12](https://github.com/BigOleHealz/event-discovery-v4/issues/12)): `ticketmaster` |
| 1 | [phila.gov calendars API](https://developer.phila.gov/api-docs/phila/calendars/v1) | No key. Returns 147 public Google Calendar ids; read each as a public iCal feed | City events: Office of Special Events, Parks & Recreation, LOVE Park, The Oval pop-up, Ring It On corridor events. Most of the 147 are civic meetings, so keep an allowlist | Low | Low | Importing: `phila-gov-calendars` |
| 1 | Generic JSON-LD crawler over venue sites | Fetch each venue’s events page, read schema.org Event objects | Any venue that publishes them. Underground Arts’ homepage alone had 64 Event objects | Low to medium | Low | Importing: `jsonld-venues` |
| 1 | [Free Library of Philadelphia](https://libwww.freelibrary.org/rss/rssmenu.cfm) | Official RSS, plus a custom feed builder by branch and event type | Author talks, branch events, kids’ programs across \~50 branches | Low | Low | Importing: `free-library` |
| 2 | Etix / Rockhouse venue sites | One parser for the shared WordPress plugin | Indie music venues, for example Johnny Brenda’s | Medium | Low | Importing: `etix-venues` |
| 2 | AXS / Seated venue sites | HTML parse per venue (AXS has no public API) | Mid-size rooms, for example Union Transfer | Medium | Low | Importing: `axs-venues`, from the venues’ public `events.json` |
| 2 | Ensemble Arts Philly | HTML parse, or Stagehand. No JSON-LD found | Kimmel Center, Academy of Music, Philadelphia Orchestra | Medium | Low | Turned off: their terms forbid automated access; asking first ([#105](https://github.com/BigOleHealz/event-discovery-v4/issues/105)): `ensemble-arts` |
| 2 | [WKDU Philly Haps](https://wkdu.org/phillyhaps) | HTML parse, no feed | Community-run live music list, about 100 shows every 3 weeks, small and DIY venues, with age limits | Medium | Low; ask the station first | Not built; asking first ([#21](https://github.com/BigOleHealz/event-discovery-v4/issues/21)) |
| 2 | [Visit Philly “This Week & Weekend”](https://www.visitphilly.com/uwishunu/things-to-do-in-philadelphia-this-week-weekend/) | HTML parse of a weekly article | About 50 curated picks a week, with addresses | Medium | Medium | Not built; asking first ([#20](https://github.com/BigOleHealz/event-discovery-v4/issues/20)) |
| 3 | [Eventbrite city pages](https://www.eventbrite.com/d/pa--philadelphia/all-events/) | JSON-LD on the discovery page: 20 Events a page, each with address and lat/lng | Workshops, community, nightlife, small promoters | Low | High: public search API is gone and scraping is likely against their terms | Not built; decision pending ([#19](https://github.com/BigOleHealz/event-discovery-v4/issues/19)) |
| 3 | [DICE Philadelphia](https://dice.fm/browse/philadelphia-60f5b88857fe332ef6268244) | Page’s embedded Next.js data, about 30 events per page | Clubs, DJ nights, indie shows | Medium | High: terms | Not built; decision pending (#19) |
| 3 | [Luma Philadelphia](https://luma.com/philadelphia) | JSON-LD list on the city page, 9 featured events | Tech, startup and social meetups | Low | Medium: terms | Not built; decision pending (#19) |
| 3 | SeatGeek API | Official API with a client id | Overlaps Ticketmaster; adds some sports and resale listings | Low | Unverified: their developer portal would not load for me, so I could not confirm sign-up is still open | Not built; to be checked ([#40](https://github.com/BigOleHealz/event-discovery-v4/issues/40)) |
| Ask | [Visit Philly Arts Event Finder](https://www.visitphilly.com/arts-event-finder/) | No public feed. Its data comes from a private backend that blocks outside calls | 180+ arts venues and organizations, launched Sept 16, 2026 | Partnership | Do not scrape; request a data feed | Not built; asking first (#20) |

## Venue site patterns

Venue sites fall into a few families, so we write one adapter per family, not one per venue. I checked five Philadelphia venues in a real browser today.

| Pattern | Example | What we parse | Reuse | Status |
| --- | --- | --- | --- | --- |
| schema.org Event JSON-LD | Underground Arts | Name, start time, venue, offers straight from the page | Any venue on a modern WordPress or Squarespace theme | Importing: Underground Arts, MilkBoy, Ardmore Music Hall, Chris’ Jazz Cafe, Helium, the Wilma |
| Etix / Rockhouse WordPress plugin | Johnny Brenda’s | Plugin’s event markup; tickets on Etix | Many indie venues share this plugin | Importing: Johnny Brenda’s, Kung Fu Necktie |
| AXS / Seated listings | Union Transfer | Venue’s own show list; tickets on AXS | Venues ticketed by AXS | Importing: Union Transfer, Franklin Music Hall |
| Server-rendered HTML, no structured data | Ensemble Arts Philly | Page HTML, or Stagehand as the fallback | Per venue | Importing: PhilaMOCA, with its own parser. Built, waiting for an Anthropic key: the Arden, Suzanne Roberts Theatre. Turned off: Ensemble Arts |

City Winery is also imported (`city-winery`), from the public JSON its events page loads.

Original next step, since done for the venues above: build a seed list of about 50 Philadelphia venues, tag each with its pattern, and start with the JSON-LD ones. The Arts Event Finder’s 180 organizations are a good checklist for that seed list even without its data.

## Coverage and what to add next (Dec 23, 2026)

A 90-day import without the Ticketmaster and Anthropic keys holds about 600 upcoming events, and nearly all of them are
nights out. Counted from a local import of the keyless sources (557 events; the city calendars and some library
events are missing from it because they need the geocoding key):

| Category | Events | | Category | Events |
| --- | --- | --- | --- | --- |
| Music | 374 | | Food & drink | 6 |
| Comedy | 145 | | Arts & theatre | 3 |
| Nightlife | 14 | | Festivals & fairs | 1 |
| Talks & learning | 14 | | Film, sports, outdoors, family, community, tech | 0 |

Weeks hold 32 to 60 events each, so the calendar is even; the gap is variety. Eleven venues supply everything, and
Helium, City Winery and Chris’ Jazz Cafe supply 60% of it. Ticketmaster would
mostly add sports and big shows. It won’t fill outdoors, family or film, so those are where new sources help most.

### Shortlist

| Rank | Source | Access | Upcoming events seen | Effort | Status |
| --- | --- | --- | --- | --- | --- |
| 1 | Schuylkill Center: hikes, workdays, children’s programs | Event data on the list page | 48 | Low | Built ([#63](https://github.com/BigOleHealz/event-discovery-v4/issues/63)): `jsonld-venues` |
| 2 | Penn Museum: family days, workshops | HTML calendar, no feed | 15 with exact dates | Low | Built ([#61](https://github.com/BigOleHealz/event-discovery-v4/issues/61)): `penn-museum` |
| 3 | Keswick Theatre: concerts, comedy | HTML list, no feed | 45 | Low | Built ([#62](https://github.com/BigOleHealz/event-discovery-v4/issues/62)): `axs-venues` |
| 4 | Colonial Theatre, Phoenixville: concerts and classic films | The data its own calendar page loads. Film times are only in a ticketing feed that refuses crawlers | 20, plus 30 films | Low | Built ([#64](https://github.com/BigOleHealz/event-discovery-v4/issues/64)): `colonial-theatre` |
| 5 | Every Free Library branch: storytimes, clubs, crafts, films, yoga, talks | The library’s own feed for each branch | About 435 | Low | Built ([#102](https://github.com/BigOleHealz/event-discovery-v4/issues/102)): `free-library` |
| 6 | PhilaMOCA: cult films, poetry, small concerts | Plain HTML with exact dates | 38 | Low | Built ([#103](https://github.com/BigOleHealz/event-discovery-v4/issues/103)): `rendered-venues` |
| 7 | Scott Arboretum, Swarthmore: garden tours, talks, workshops, children’s sessions | Event data on the list page | 33, after leaving out online and members-only events | Low | Built ([#104](https://github.com/BigOleHealz/event-discovery-v4/issues/104)): `jsonld-venues` |
| 8 | Bartram’s Garden: free outdoor days | Same calendar plugin as the Schuylkill Center | 0 in winter | Low | Look again in March ([#65](https://github.com/BigOleHealz/event-discovery-v4/issues/65)) |

All eight allow our crawler in `robots.txt`. With the first four, the map gains its first outdoors, family,
community and film events. Sports stay missing, which is
fine for now: Ticketmaster is low priority (Dec 23, 2026), because most people already hear about big games and shows.
Local events that people wouldn’t otherwise find come first.

### Checked and not worth building

| Source | Why not |
| --- | --- |
| SeatGeek API | Its [API terms](https://seatgeek.com/api-terms) forbid systematically downloading or storing its data, which is what an import does, and require its logo wherever the data appears |
| Temple University | [Its calendar](https://now.temple.edu/events) shows no feed, and a sample page was mostly admissions sessions and staff training |
| Penn Today | [Its events page](https://penntoday.upenn.edu/events) listed one event, for students only, and shows no feed. Penn’s schools have their own feeds, but they are mostly seminars |
| Philadelphia Museum of Art | [Its events page](https://www.philamuseum.org/events) lists only a standing tour |
| Franklin Institute | [Its calendar](https://fi.edu/en/events-calendar) had two events, one for members only |
| Ensemble Arts (Kimmel Center, Academy of Music) | Built, then turned off: its [terms](https://www.ensembleartsphilly.org/meta/terms-of-use) forbid automated access. Permission first ([#105](https://github.com/BigOleHealz/event-discovery-v4/issues/105)) |
| Science History Institute | Its [terms](https://www.sciencehistory.org/terms-of-use/) forbid robots and any automated access without written consent, although `robots.txt` allows it ([#104](https://github.com/BigOleHealz/event-discovery-v4/issues/104)) |
| More city calendars | Read 26 more of the city’s public calendars: nothing coming up except online classes and civic meetings |
| Philadelphia Film Society | [Its site](https://filmadelphia.org) shows date ranges for series, not screening times |

## Ruled out

| Source | Why not |
| --- | --- |
| [Phillyfunguide](https://philaculture.org/about-us/press-room/news/update-on-phillyfunguide-and-funsavers/) | Shut down on Aug 31, 2024. It was the old citywide arts calendar |
| [Greater Philadelphia Cultural Alliance iCal](https://philaculture.org/events/?ical=1) | Only 4 of its own member events, and the feed has the wrong time zone |
| [Meetup API](https://help.meetup.com/hc/en-us/articles/41453576628749) | Needs a paid Meetup Pro subscription, and approval is not guaranteed |
| Eventbrite public search API | Removed; only the city pages above remain |
| Resident Advisor | No public API; its site data is undocumented. Overlaps DICE for club nights |
| Songkick and Bandsintown APIs | From memory, not checked today: Songkick is closed to new partners and Bandsintown is scoped to artists, not cities |
| [Philadelphia Inquirer](https://inquirer.com/freecalendar) | Weekly editorial roundup, no calendar feed |
| Drexel events | Old ASP.NET calendar with no feed found. Penn and Temple are worth a second look later |

## Open questions

- [ ] Do we pull from Eventbrite, DICE and Luma pages despite their terms, or stay with official feeds and venue sites? My view: venue sites first, then decide once the app has users.
- [ ] Should I draft an email to Visit Philadelphia asking for an Arts Event Finder data feed?
- [ ] City limits only, or also the suburbs Visit Philly calls “the Countryside”?

## Sources

- [phila.gov calendars API docs](https://developer.phila.gov/api-docs/phila/calendars/v1)
- [Free Library RSS feeds](https://libwww.freelibrary.org/rss/rssmenu.cfm)
- [Visit Philadelphia: Arts Event Finder launch](https://www.visitphilly.com/media-center/press-releases/visit-philadelphia-launches-philly-arts-event-finder/)
- [Visit Philly Arts Event Finder](https://www.visitphilly.com/arts-event-finder/)
- [Phillyfunguide shutdown notice](https://philaculture.org/about-us/press-room/news/update-on-phillyfunguide-and-funsavers/)
- [Meetup API access requirements](https://help.meetup.com/hc/en-us/articles/41453576628749)
- [WKDU Philly Haps](https://wkdu.org/phillyhaps)
- [Eventbrite Philadelphia](https://www.eventbrite.com/d/pa--philadelphia/all-events/), [DICE Philadelphia](https://dice.fm/browse/philadelphia-60f5b88857fe332ef6268244), [Luma Philadelphia](https://luma.com/philadelphia)
- Venue sites checked in the browser: [Underground Arts](https://www.undergroundarts.org/), [Johnny Brenda’s](https://www.johnnybrendas.com/), [Union Transfer](https://utphilly.com/), [Ensemble Arts Philly](https://www.ensembleartsphilly.org/tickets-and-events)
