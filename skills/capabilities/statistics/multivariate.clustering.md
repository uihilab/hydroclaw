---
name: multivariate.clustering
description: Clustering of sites or cells (regionalization) (Statistics).
---

# Clustering of sites or cells (regionalization)

`multivariate.clustering` · Statistics · Modes of variability (EOF, MCA, CCA) and clustering. Generated from the method graph and the method library by `scripts/refresh-procedures.mjs`; do not edit by hand.

## Inputs and outputs
- In `file`: `table<static,$s>[]`
- Out `file`: `table<static,$s>[]:mask`
- Out `metrics`: `table<static,region>[]:metrics`

## Parameters
| Parameter | Type | Default | Notes |
|---|---|---|---|
| `method` | string (kmeans, ward) | `"ward"` |  |
| `n_clusters` | integer |  | Chosen by silhouette width when omitted |
| `features` | string[] |  |  |
| `standardize` | boolean | `true` |  |

## Methods

### k-means clustering (`cluster.kmeans`)
Standardize the features; partition sites into k clusters by Lloyd's algorithm from many random starts, keeping the solution with the smallest within-cluster sum of squares; choose k by the mean silhouette width when not given.
- References: Lloyd1982 (Lloyd, S. P. (1982). Least squares quantization in PCM. IEEE Transactions on Information Theory, 28(2), 129–137.); Rousseeuw1987 (Rousseeuw, P. J. (1987). Silhouettes: A graphical aid to the interpretation and validation of cluster analysis. Journal of Computational and Applied Mathematics, 20, 53–65.)
- Implementations: `python:sklearn.cluster.KMeans`, `r:stats::kmeans`
- Validation sources: cross_implementation: scikit-learn KMeans versus R stats::kmeans(algorithm='Lloyd') with the same starts
- Runs: nothing yet; a plan that needs it asks for `run_method` code, which the script guard checks

### Hierarchical clustering by Ward's minimum-variance method (`cluster.ward`)
Standardize the features; merge sites agglomeratively, each time joining the pair of clusters whose union least increases the total within-cluster sum of squares; cut the tree at k clusters (silhouette width when not given). Commonly used to form candidate regions for regional frequency analysis.
- References: Ward1963 (Ward, J. H., Jr. (1963). Hierarchical grouping to optimize an objective function. Journal of the American Statistical Association, 58(301), 236–244.); HoskingWallis1997 (Hosking, J. R. M., & Wallis, J. R. (1997). Regional frequency analysis: An approach based on L-moments. Cambridge University Press.); Rousseeuw1987 (Rousseeuw, P. J. (1987). Silhouettes: A graphical aid to the interpretation and validation of cluster analysis. Journal of Computational and Applied Mathematics, 20, 53–65.)
- Implementations: `python:scipy.cluster.hierarchy.linkage`, `python:sklearn.cluster.AgglomerativeClustering`, `r:stats::hclust`
- Validation sources: cross_implementation: scipy linkage(method='ward') versus R hclust(method='ward.D2') merge heights
- Runs: nothing yet; a plan that needs it asks for `run_method` code, which the script guard checks
