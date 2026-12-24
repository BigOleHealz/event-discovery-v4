# The daily event import

`.github/workflows/import.yml` runs `pnpm worker` once a day, overnight in Philadelphia, and writes to the live
database. GitHub often starts scheduled runs hours late, or not at all, so there are three start times: 05:17, 07:43
and 10:17 UTC (12:17, 2:43 and 5:17 AM in winter, an hour later in summer). Once a scheduled import has worked, the
others that day (UTC) do nothing.

## Secrets

Set under **Settings > Secrets and variables > Actions** in the repository.

| Secret | Needed? | Without it |
| --- | --- | --- |
| `DATABASE_URL` | Yes: Neon's **pooled** string | The run fails at once |
| `GOOGLE_GEOCODING_API_KEY` | Yes, in practice | Events at venues without known coordinates are left out |
| `TICKETMASTER_API_KEY` | No | The Ticketmaster source is skipped |
| `ANTHROPIC_API_KEY` | No | Venues whose pages need Claude to read them are skipped, and unclear events go in "other" |

A skipped source doesn't fail the run. After adding a key, the next run uses it.

The repository and its run logs are public. Never add a `pull_request` or `pull_request_target` trigger to this
workflow, and never print a request URL or connection string from the worker.

## Run it by hand

In the **Actions** tab, open **Daily event import** and choose **Run workflow**. Leave the source blank for a full
import, or give one source id. Running it twice doesn't create duplicates.

## When it fails

The run fails when a source errors or returns no upcoming events. Sources that worked are still saved. The workflow
then opens an issue called "The daily event import is failing", assigned to the repository owner, and comments on it
for each further failure. The next full import that works closes it. To test the alert, run the workflow with a
source id that doesn't exist.

The table at the end of the "Import events" step shows each source. "venues with 0" names single venues that gave
nothing; that alone doesn't fail the run.

## Events a venue removes

An event that all its sources have stopped listing for more than 3 days is hidden from the map and "For you". The
"unlisted" column counts them. Its own page, RSVPs and invites keep working and say it is no longer listed, and it
returns if a source lists it again. A source that fails or is skipped hides nothing. The rules are in
[the worker's README](../apps/worker/README.md#pipeline).

To put one back by hand: `update events set status = 'scheduled' where id = '<event id>';`. The next import hides it
again if its sources still don't list it.

## Switch off one source

```sql
update sources set enabled = false where id = 'free-library';
```

## Geocoding limit

Google Cloud allows 300 lookups a day, shared with the website's place search. Each run stops after 200
(`GEOCODE_MAX_PER_RUN`), and events at venues not placed yet wait for the next run. Each venue is looked up only once.

## If it stops running

GitHub switches off schedules in public repositories after 60 days without repository activity. To turn it back on,
open the workflow in the **Actions** tab and choose **Enable workflow**.
