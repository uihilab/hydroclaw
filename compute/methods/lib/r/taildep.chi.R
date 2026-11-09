library(evd)
p <- inputs()
d <- read.csv(p$file)
x <- as.matrix(d[,c("skew_surge_m","flow_cfs")])
x[,2] <- x[,2]*0.028316846592
if(nrow(x)<100) fail("Too few complete pairs for tail dependence")
# evd supplies chi, chi-bar and its delta-method intervals; do not save diagnostic device.
pdf(NULL)
z <- evd::chiplot(x,nq=1000,conf=0.95,ask=FALSE)
dev.off()
qs <- if(!is.null(p$quantiles)) unlist(p$quantiles) else c(.95,.99)
getv <- function(a,j,u) approx(z$quantile,as.matrix(a)[,j],xout=u,rule=1)$y
result <- data.frame(u=qs,
 # evd::chiplot columns are (lower limit, estimate, upper limit): chilow, chi, chiupp
 chi=getv(z$chi,"chi",qs),chi_low=getv(z$chi,"chilow",qs),chi_high=getv(z$chi,"chiupp",qs),
 chibar=getv(z$chibar,"chib",qs),chibar_low=getv(z$chibar,"chiblow",qs),chibar_high=getv(z$chibar,"chibupp",qs))
result$joint_days <- sapply(qs,function(u) sum(x[,1]>quantile(x[,1],u)&x[,2]>quantile(x[,2],u)))
result$joint_probability <- result$joint_days/nrow(x)
result$surge_threshold_m <- sapply(qs,function(u) quantile(x[,1],u))
result$discharge_threshold_m3s <- sapply(qs,function(u) quantile(x[,2],u))
path <- out("tail_dependence.csv")
write.csv(result,path,row.names=FALSE)
complete(list(output_file=path,paired_days=nrow(x),confidence=.95,interval_assumption="evd delta method assumes independent observations; serial dependence may widen uncertainty",unsupported_thresholds=result$u[is.na(result$chi)]))

