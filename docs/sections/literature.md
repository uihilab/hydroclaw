# Literature

**Literature** keeps you current with water research. It lists recent papers from four sources, lets you filter them by topic or search them, and writes a short digest of what is new. Use it to follow your field and to find candidate references for a study. Read a paper before you cite it.

## The page

- **Sources.** Tabs for **EarthArXiv**, **HESS** (Hydrology and Earth System Sciences), **WRR** (Water Resources Research), and **USGS Pubs**, with **Refresh** on the right. Under the tabs are a line about the source and the date its list was fetched.
- **Filters.** **All**, then topic chips with their counts: Floods, Drought, Groundwater, Precipitation, Snow and ice, Coasts and oceans, Water quality, Remote sensing, and Models and ML. Topics are assigned from the title and abstract, and a paper can carry several. A search box ("Search titles, abstracts, authors") narrows the list further.
- **Papers.** A numbered list. Each entry has the title (which links to the paper), the first authors, the journal, the date, its topics, and the start of the abstract.
- **What's new.** A panel with a digest of the list, written by a language model. Numbers in the digest refer to the numbered papers. The panel names the model, says whether the digest was saved earlier, and gives its date. With a topic or search filter active, **Summarize these N** writes a digest of only those papers.

## How to use it

1. Pick a source.
2. Read the digest of the whole list, which is written when the list loads.
3. Narrow the list with a topic chip, the search box, or both, then select **Summarize these N** for a digest of just those papers.
4. Open a paper by its title. Use **Refresh** to fetch the source again.

## Where the papers come from

| Source | What is fetched |
|---|---|
| EarthArXiv | Preprints from the last 21 days, kept to water topics |
| HESS | The journal's latest articles (Copernicus feed) |
| WRR | The journal's latest 20 articles (Wiley feed) |
| USGS Pubs | USGS Publications Warehouse results for hydrology from the last year (20 results) |

Lists are saved in `~/.hydroclaw/literature/` for six hours, and digests in `~/.hydroclaw/literature-digests/`, so reopening the page costs nothing. A digest uses at most 30 papers.

## Good to know

- Fetching papers needs a network connection. When a source cannot be reached, the page shows the saved list and says so.
- A digest needs a language model. HydroClaw first tries the provider you prefer in Settings → **Agent**, then any other model available (a local model server, an API-key model, or a signed-in agent CLI). If none answers, the page asks you to sign in under Settings → **Agent**.
- A digest is a pointer, not a source. Cite papers, never the digest, and verify each reference you add to a manuscript (see [Agents](../guide/agents.md) and the manuscript steps in [Studies](../guide/studies.md)).
