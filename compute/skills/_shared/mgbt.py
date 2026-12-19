"""Multiple Grubbs-Beck low-outlier test of Bulletin 17C (Cohn et al., 2013), ported from the R package MGBT 1.1.8
(Asquith, Kiang and Cohn; MGBT17c, RthOrderPValueOrthoT, peta, VMS, EMS, V, CondMomsChi2, gtmoms, mgbt.sweeper).
The p-value integral over the order statistic's beta quantile uses fixed Gauss-Legendre nodes on the vectorized
integrand instead of R's adaptive integrate(), which agrees to the precision the test needs.

    mgbt17c(flows) -> {'klow': number of PILFs, 'threshold': smallest peak kept, 'pvalues': [...]}
"""
import math

import numpy as np
from scipy import special, stats

_NODES, _WEIGHTS = np.polynomial.legendre.leggauss(400)


def gtmoms(xsi, r):
    """Moments of the standard normal above xsi (vectorized): Psi(x, r) = (r-1) Psi(x, r-2) + x^(r-1) H(x)."""
    h = np.exp(stats.norm.logpdf(xsi) - stats.norm.logsf(xsi))
    if r == 0:
        return np.ones_like(xsi)
    if r == 1:
        return h
    return (r - 1) * gtmoms(xsi, r - 2) + h * xsi ** (r - 1)


def _pieces(n, r, z):
    """Everything peta needs at the normal quantiles z of the r-th order statistic (all vectorized)."""
    k = n - r
    E1, E2, E3, E4 = (gtmoms(z, i) for i in (1, 2, 3, 4))
    c2 = E2 - E1 ** 2
    c3 = E3 - 3 * E2 * E1 + 2 * E1 ** 3
    c4 = E4 - 4 * E3 * E1 + 6 * E2 * E1 ** 2 - 3 * E1 ** 4
    v11 = c2 / k
    v12 = c3 / math.sqrt(k * (k - 1))
    v22 = (c4 - c2 ** 2) / k + 2 / ((k - 1) * k) * c2 ** 2
    m1, m2 = c2, v22                                   # CondMomsChi2
    alpha = m1 ** 2 / m2
    beta = m2 / m1
    with np.errstate(all='ignore'):
        es = np.sqrt(beta) * np.exp(special.gammaln(alpha + 0.5) - special.gammaln(alpha))   # EMS[2]
    em = E1                                            # EMS[1]
    # VMS
    vms11 = v11
    vms12 = v12 / (2 * es)
    vms22 = c2 - es ** 2
    return em, es, vms11, vms12, vms22, m1, m2


def peta(pzr, n, r, eta):
    br = stats.beta.ppf(pzr, r, n + 1 - r)
    zr = stats.norm.ppf(br)
    em, es, cov11, cov12, cov22, m1, m2 = _pieces(n, r, zr)
    lam = cov12 / cov22
    etap = eta + lam
    mump = em - lam * es
    with np.errstate(all='ignore'):
        sigmamp = np.sqrt(cov11 - cov12 ** 2 / cov22)
        q = -(np.sqrt(m1) / sigmamp) * etap
        df = 2 * (m1 ** 2 / m2)
        ncp = (mump - zr) / sigmamp
        p = 1.0 - stats.nct.cdf(q, df, ncp)
    return np.where(np.isfinite(sigmamp) & np.isfinite(p), p, 1.0)


def rth_order_pvalue(n, r, eta):
    a = math.sqrt(np.finfo(float).eps)
    b = 1 - a
    x = 0.5 * (b - a) * _NODES + 0.5 * (b + a)
    return float(0.5 * (b - a) * np.sum(_WEIGHTS * peta(x, n, r, eta)))


def sweeper(pvs, alphaout=0.005, alphain=0.0, alphazeroin=0.10):
    n2 = len(pvs)
    j1 = j2 = j3 = 0
    for i in range(n2, 0, -1):
        if pvs[i - 1] < alphaout:
            j1 = i
            break
    if j1 < n2:
        for i in range(j1 + 1, j1 + n2 + 1):
            if pvs[i - 1] >= alphain:
                j2 = i - 1
                break
    for i in range(1, n2 + 1):
        if pvs[i - 1] >= alphazeroin:
            j3 = i - 1
            break
    return max(j1, j2, j3)


def mgbt17c(flows, alphaout=0.005, alphain=0.0, alphazeroin=0.10):
    x = np.sort(np.asarray([f for f in flows if f is not None and not math.isnan(f)], dtype=float))
    n = len(x)
    if n < 3 or len(np.unique(x)) == 1:
        return {'klow': 0, 'threshold': 0.0, 'pvalues': []}
    n2 = n // 2
    small = math.sqrt(np.finfo(float).eps)
    zt = np.log10(np.maximum(small, x))
    w = [(zt[i] - zt[i + 1:].mean()) / zt[i + 1:].std(ddof=1) for i in range(n2)]
    pv = [rth_order_pvalue(n, i + 1, w[i]) for i in range(n2)]
    k = sweeper(pv, alphaout, alphain, alphazeroin)
    if k >= n:
        return {'klow': 0, 'threshold': 0.0, 'pvalues': pv}
    return {'klow': k, 'threshold': float(x[k]) if k > 0 else 0.0, 'pvalues': pv}
