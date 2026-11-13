import json
import numpy as np
import pandas as pd
import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
import matplotlib.dates as mdates
from scipy.stats import bootstrap
from hydro_style import apply_publication_style, finalize_figure, PALETTE, ROLE_COLORS, show, label
p = inputs()
site_label = str(p["place_label"])
e = pd.read_csv(p["file"], parse_dates=["date","end_date","peak_date"])
q = pd.read_csv(p["discharge"], parse_dates=["date"])
r = pd.read_csv(p["precipitation"], parse_dates=["date"])
split = pd.Timestamp(p["split_date"])
start, end = pd.Timestamp(p["start"]), pd.Timestamp(p["end"])
required = ["rain_mm","quickflow_mm","peak_cfs","runoff_coefficient"]
if e.empty or any(c not in e for c in required): fail("Event table is empty or lacks the required columns.")
raincol = next((c for c in ["precipitation_sum","precipitation_mm","precip_mm","precipitation"] if c in r),None)
flowcol = next((c for c in ["flow_cfs","discharge_cfs","discharge"] if c in q),None)
if raincol is None or flowcol is None: fail("Daily input columns are unrecognized; inspect their headers.")
e["peak_si"] = pd.to_numeric(e["peak_cfs"])*0.028316846592
q["q_si"] = pd.to_numeric(q[flowcol])*0.028316846592 if "cfs" in flowcol else pd.to_numeric(q[flowcol])
r["rain_si"] = pd.to_numeric(r[raincol])
for df in [e,q,r]:
    if df.date.min() < start or df.date.max() > end: fail("Input dates lie outside the study period.")
if q.q_si.isna().all() or r.rain_si.isna().all(): fail("No usable daily discharge or precipitation.")
e["period"] = np.where(e.end_date < split,"Before",np.where(e.date >= split,"After","Straddles"))
e["wy"] = e.date.dt.year + (e.date.dt.month >= 10).astype(int)
e["summer"] = e.date.dt.month.isin([7,8,9])
e["flag"] = e.runoff_coefficient > 1
colors = {"Before":PALETTE["blue_main"],"After":PALETTE["red_strong"],"Straddles":"#777777"}
comparison_path = out("comparison_events.csv")
e.loc[e.period != "Straddles",["date","end_date","rain_mm","quickflow_mm","peak_cfs","peak_date","runoff_coefficient"]].to_csv(comparison_path,index=False)
e["peak_display"] = show(e.peak_si.to_numpy(),"discharge")
e["rain_display"] = show(e.rain_mm.to_numpy(),"depth")
e["quickflow_display"] = show(e.quickflow_mm.to_numpy(),"depth")
apply_publication_style(font_size=11,axes_linewidth=1.1)
plt.rcParams.update({"legend.fontsize":10,"axes.grid":False,"savefig.facecolor":"white"})
figures=[]
figure_outputs=[]
captions=[]
def panel(ax, letter):
    ax.text(0.0,1.025,letter+"  "+site_label,transform=ax.transAxes,ha="left",va="bottom",fontweight="bold",fontsize=11)
    ax.grid(axis="y",alpha=.18,zorder=0)
def save(fig,name,caption):
    paths=finalize_figure(fig,out(name+".png"),formats=["png","pdf"],dpi=300,pad=1.8)
    figures.append(str(out(name+".png")))
    figure_outputs.extend(str(x) for x in paths)
    captions.append({"figure":name+".png","caption":caption})
def dates(ax):
    locator=mdates.AutoDateLocator(minticks=5,maxticks=9)
    ax.xaxis.set_major_locator(locator)
    ax.xaxis.set_major_formatter(mdates.ConciseDateFormatter(locator))
    ax.set_xlabel("Date")
def groups(ax,x,y,frame=e,legend=False):
    for name in ["Before","After","Straddles"]:
        d=frame[frame.period==name]
        if len(d): ax.scatter(d[x],d[y],s=30,color=colors[name],label=name,alpha=.8,edgecolors="white",linewidths=.4,zorder=3)
    if legend: ax.legend(loc="upper left",frameon=False)
def breakpoint(ax):
    ax.axvline(split,color="#444444",ls="--",lw=1,label="Fire start")
# Full daily records preserve observed variation and the complete time extent.
fig,axs=plt.subplots(2,1,figsize=(12,6.2),sharex=True)
axs[0].plot(q.date,show(q.q_si.to_numpy(),"discharge"),lw=.8,color=colors["Before"])
axs[0].set_ylabel(label("Daily mean discharge","discharge"))
axs[1].bar(r.date,show(r.rain_si.to_numpy(),"depth"),width=1,color="#667f91",linewidth=0)
axs[1].set_ylabel(label("Daily precipitation","depth"))
for i,ax in enumerate(axs):
    panel(ax,chr(97+i)); breakpoint(ax)
    ax.set_ylim(bottom=0)
axs[0].legend(loc="upper right",frameon=False)
dates(axs[1])
save(fig,"daily_context","Daily mean USGS discharge and Open-Meteo precipitation sampled at the gage over the full study period. Dashed line: 6 April 2022, the Hermits Peak fire start, used as a chronological breakpoint. Point precipitation is not a catchment mean; no causal wildfire effect is inferred. Daily discharge cannot resolve instantaneous flood peaks.")
# Event dots; log coefficients retain values above one and expose the lower range.
fig,axs=plt.subplots(2,1,figsize=(12,6.5),sharex=True)
groups(axs[0],"date","runoff_coefficient",legend=True)
axs[0].set_yscale("log"); axs[0].set_ylabel("Event runoff coefficient (dimensionless)")
axs[0].axhline(1,color="#777777",lw=.8,ls=":",label="Coefficient = 1")
flag=e[e.flag]
axs[0].scatter(flag.date,flag.runoff_coefficient,s=80,facecolors="none",edgecolors="#222222",linewidths=1.2,zorder=4)
groups(axs[1],"date","peak_display")
axs[1].set_ylabel(label("Event peak daily mean discharge","discharge")); axs[1].set_ylim(bottom=0)
for i,ax in enumerate(axs): panel(ax,chr(97+i)); breakpoint(ax)
for ax,col in [(axs[0],"runoff_coefficient"),(axs[1],"peak_display")]:
    d=e.loc[e[col].idxmax()]
    ax.annotate(d.peak_date.strftime("%Y-%m-%d"),(d.date,d[col]),xytext=(7,-17),textcoords="offset points",fontsize=9)
dates(axs[1])
save(fig,"event_runoff_coefficients","Individual separated events, colored before or after 6 April 2022; gray events straddle the breakpoint and are excluded from comparisons. The coefficient axis is logarithmic and retains all values, including coefficients above one (outlined), which can reflect snowmelt, spatially mismatched precipitation or event pairing. Bottom: maximum daily mean discharge within each event, not an instantaneous peak. Labels identify the largest events.")
# Rainfall response and seasonality diagnose confounding rather than fit a causal model.
fig,axs=plt.subplots(1,2,figsize=(12,5))
groups(axs[0],"rain_display","quickflow_display",legend=True)
axs[0].set_xlabel(label("Paired event precipitation","depth")); axs[0].set_ylabel(label("Event quickflow depth","depth"))
axs[0].set_xscale("log"); axs[0].set_yscale("log")
groups(axs[1],"rain_display","peak_display")
axs[1].set_xlabel(label("Paired event precipitation","depth")); axs[1].set_ylabel(label("Event peak daily mean discharge","discharge"))
axs[1].set_xscale("log"); axs[1].set_yscale("log")
for i,ax in enumerate(axs): panel(ax,chr(97+i))
save(fig,"rainfall_response","Event quickflow depth and peak daily mean discharge against paired point precipitation. Both axes are logarithmic, with every event retained. Colors indicate chronological period. This diagnostic exposes differences in event rainfall and response; it is not a fitted fire-effect model.")
fig,axs=plt.subplots(2,1,figsize=(11,6.3),sharex=True)
for name in ["Before","After","Straddles"]:
    d=e[e.period==name]
    if len(d):
        x=d.date.dt.month.to_numpy()+.18*np.sin(np.arange(len(d))*2.399)
        axs[0].scatter(x,d.runoff_coefficient,s=28,color=colors[name],label=name,alpha=.8)
        axs[1].scatter(x,d.peak_display,s=28,color=colors[name],alpha=.8)
axs[0].set_yscale("log"); axs[0].set_ylabel("Event runoff coefficient (dimensionless)")
axs[1].set_ylabel(label("Event peak daily mean discharge","discharge")); axs[1].set_ylim(bottom=0)
axs[1].set_xticks(range(1,13),["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"])
axs[1].set_xlabel("Event start month"); axs[0].legend(loc="upper right",frameon=False)
for i,ax in enumerate(axs): panel(ax,chr(97+i))
save(fig,"event_seasonality","Event response by start month, with deterministic horizontal offsets for legibility. Coefficients above one are retained. Spring responses can include snowmelt; a July-September comparison is supplied separately as a seasonal sensitivity check. Counts differ between periods and these plots are not event-frequency estimates.")
# Uncertainty: percentile bootstrap resampling whole water years, via scipy.
summary=[]
for subset,mask in [("All events",np.ones(len(e),dtype=bool)),("Jul-Sep",e.summer.to_numpy())]:
    for metric in ["runoff_coefficient","peak_si"]:
        for name in ["Before","After"]:
            d=e[mask & (e.period==name)].dropna(subset=[metric])
            values=d[metric].to_numpy()
            yrs=d.wy.unique()
            if not len(values): fail("No events in comparison group "+subset+" "+name)
            blocks={j:d.loc[d.wy==year,metric].to_numpy() for j,year in enumerate(yrs)}
            def statistic(ids):
                return np.median(np.concatenate([blocks[int(j)] for j in ids]))
            if len(yrs)>1:
                b=bootstrap((np.arange(len(yrs)),),statistic,vectorized=False,n_resamples=4999,method="percentile",rng=np.random.default_rng(347))
                lo,hi=float(b.confidence_interval.low),float(b.confidence_interval.high)
            else: lo,hi=np.nan,np.nan
            med=float(np.median(values))
            if metric=="peak_si":
                med,lo,hi=show(np.array([med,lo,hi]),"discharge")
            summary.append({"subset":subset,"metric":"peak_daily_mean_discharge" if metric=="peak_si" else metric,"period":name,"events":len(d),"water_years_with_events":len(yrs),"median":med,"ci_low":lo,"ci_high":hi,"unit":"ft3/s" if metric=="peak_si" else "dimensionless"})
s=pd.DataFrame(summary)
s.to_csv(out("before_after_summary.csv"),index=False)
fig,axs=plt.subplots(2,2,figsize=(11,7.2),sharey="row")
for row,metric in enumerate(["runoff_coefficient","peak_daily_mean_discharge"]):
    for col,subset in enumerate(["All events","Jul-Sep"]):
        ax=axs[row,col]
        mask=np.ones(len(e),dtype=bool) if subset=="All events" else e.summer.to_numpy()
        for x,name in enumerate(["Before","After"]):
            d=e[mask & (e.period==name)]
            vals=d.runoff_coefficient if row==0 else d.peak_display
            ax.scatter(x+.14*np.sin(np.arange(len(d))*2.399),vals,s=19,alpha=.45,color=colors[name],edgecolors="none")
            z=s[(s.metric==metric)&(s.subset==subset)&(s.period==name)].iloc[0]
            ax.errorbar(x+.27,z["median"],yerr=np.array([[max(0,z["median"]-z.ci_low)],[max(0,z.ci_high-z["median"])]]),fmt="D",color=colors[name],ecolor="#222222",capsize=4,markersize=6,zorder=5)
        if row==0: ax.set_yscale("log")
        else: ax.set_ylim(bottom=0)
        ax.set_xticks([0,1],["Before\n(n="+str(int(s[(s.metric==metric)&(s.subset==subset)&(s.period=="Before")].iloc[0].events))+")","After\n(n="+str(int(s[(s.metric==metric)&(s.subset==subset)&(s.period=="After")].iloc[0].events))+")"]); ax.set_xlabel("Period: "+subset)
        ax.set_ylabel("Event runoff coefficient (dimensionless)" if row==0 else label("Event peak daily mean discharge","discharge"))
        panel(ax,chr(97+row*2+col))
save(fig,"before_after_comparison","Individual events (dots), medians (diamonds) and 95% percentile bootstrap intervals (bars). Columns: all events and July-September events. Whole water years with events are resampled within each period (4,999 replicates), preserving within-year event clustering. The small number of post-breakpoint years limits uncertainty assessment. Events straddling 6 April 2022 are excluded; coefficients above one are retained. Differences are descriptive and do not establish a wildfire effect.")
# Identify extreme events in an auditable table, in display units.
cols=["date","end_date","peak_date","period","rain_display","quickflow_display","peak_display","runoff_coefficient","flag"]
e.sort_values("peak_si",ascending=False)[cols].head(10).to_csv(out("largest_events.csv"),index=False)
e[cols+["wy","summer"]].to_csv(out("events_with_diagnostics.csv"),index=False)
e[e.flag][cols].to_csv(out("coefficients_above_one.csv"),index=False)
with open(out("figure_captions.json"),"w") as f: json.dump(captions,f,indent=2)
with open(out("README.md"),"w") as f:
    f.write("# "+site_label+" runoff figures\n\nAll figures are saved as 300-dpi PNG and vector PDF. Data and captions come only from the plan inputs.\n\n")
    for c in captions:
        stem=c["figure"][:-4]
        f.write("## "+stem.replace("_"," ")+"\n\n[PNG]("+stem+".png) | [PDF]("+stem+".pdf)\n\n"+c["caption"]+"\n\n")
    f.write("## Data coverage\n\n[PNG](../coverage_fig/data_coverage.png) | [PDF](../coverage_fig/data_coverage.pdf) | [Coverage table](../coverage_fig/datasets.csv)\n\n## Supporting tables\n\n[Before/after summary and uncertainty](before_after_summary.csv) | [Largest events](largest_events.csv) | [Flagged coefficients](coefficients_above_one.csv) | [All event diagnostics](events_with_diagnostics.csv)\n\n")
    f.write("## Interpretation and units\n\nDischarge: ft3/s. Precipitation and runoff depth: inches. Coefficients: dimensionless. The event CSV originally contains cfs and mm; values are converted to SI before display conversion. Chronological comparison does not demonstrate burned-basin exposure or causation. The retained locator map has an unresolved basin-area discrepancy relative to the USGS metadata used for event normalization, so its basin outline must be verified separately. Confirm overlap of the fire footprint with the contributing basin and use catchment-average precipitation before attributing response differences to fire. No observations or coefficients above one are removed. The original Lyne-Hollick event separation is reused unchanged. July-September is a diagnostic subset, not a snowmelt classification. Bootstrap intervals are conditional on observed water years and may be unstable with few post-breakpoint years. Partial water years are retained as chronological groups.\n")
complete({"output_file":str(out("event_runoff_coefficients.png")),"outputs":figure_outputs,"comparison_file":str(comparison_path),"summary_file":str(out("before_after_summary.csv")),"metrics":{"events":len(e),"before_events":int((e.period=="Before").sum()),"after_events":int((e.period=="After").sum()),"straddling_events":int((e.period=="Straddles").sum()),"coefficients_above_one":int(e.flag.sum())}})
