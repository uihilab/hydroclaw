# Example study: compound flooding at three Gulf estuaries

The repository holds  complete study in [`examples/gulf-compound-flooding`](https://github.com/uihilab/hydroclaw/tree/main/examples/gulf-compound-flooding). The main question focused on how large storm-surge extremes are at Galveston, Pensacola and Apalachicola bays, how strongly they depend on the discharge of the rivers confluence, and which storms produce these extremes over the period of 1990–2023.

| Estuary | NOAA tide gauge | USGS streamgage |
|---|---|---|
| Galveston Bay | 8771450 | 08066500 (Trinity River) |
| Pensacola Bay | 8729840 | 02375500 (Escambia River) |
| Apalachicola Bay | 8728690 | 02359170 (Apalachicola River) |

Each estuary is one question: skew surge from hourly water levels and tidal predictions, annual maxima and generalized extreme value return levels, tail dependence and lagged correlation with daily discharge, compound days, seasonality, and the tropical cyclones behind each event. A last question compares the estuaries.

## Two agents, same requests

The study was run twice, with the same scope and the same requests, by two agents:

| Instance | Agent and model | Requests to the agent before the comparison figures | Weighted tokens |
|---|---|---:|---:|
| `codex-gpt-6.1-sol` | Codex, GPT-6.1 Sol, medium effort | 3 | 356,797 |
| `antigravity-gemini-4-argon` | Antigravity, Gemini 4 Argon, low effort | 1 | 82,134 |

In both, the analyses of the three estuaries ran from the study page without a failed step and without agent tokens. Codex wrote its own scripts for the comparison figures; the Antigravity instance was run after these figures moved into a skill, so its comparison question needed no script and no request to the agent.

The instances agreed on the 100-year skew surge within 0.37 m at Pensacola and Apalachicola. At Galveston, the Antigravity script measured annual coverage by counting tidal cycles and kept 13 of 34 years, without 2008 (Hurricane Ike); the recipe now defines coverage as the share of hourly observations in a year.

![Figures that compare the three estuaries, drawn by the comparison skill in the Antigravity instance.](images/comparison.png)

## What each instance holds

- `Analysis/<question>/`: tables and figures of each step, with the question's scope.
- `.hydroclaw/`: the plans, scripts the agent wrote, provenance record of every run, and the tokens of every request.
- `Data/<request>/dataset.json`: what was requested, the version retrieved with checksums, and the tool that retrieved it.
- `Reporting/paper/`: the facts sheet built from the run records and the manuscript skeleton.

Beside the two instances, `records/` lists the requests, token use, runs and failures of each.

The downloaded data are not included. Add an instance folder as an existing workspace on the Studies page and run each question's plan; the data are retrieved again from NOAA CO-OPS, the USGS Water Data APIs and the National Hurricane Center.
