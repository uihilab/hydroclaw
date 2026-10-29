p <- inputs()
d <- read.csv(p$file); d$date <- as.Date(d$date)
d <- merge(data.frame(date=seq(min(d$date),max(d$date),by="day")),d,all.x=TRUE)
surge <- d$skew_surge_m; flow <- d$flow_cfs*.028316846592
maxlag <- as.integer(p$max_lag)
rows <- lapply(seq(-maxlag,maxlag),function(k) {
 i <- seq_len(nrow(d)); j <- i+k
 keep <- j>=1 & j<=nrow(d);i<-i[keep];j<-j[keep]
 good <- is.finite(surge[i]) & is.finite(flow[j]);i<-i[good];j<-j[good]
 if(length(i)<30) return(data.frame(lag_days=k,r=NA,ci_low=NA,ci_high=NA,n=length(i)))
 # For each lag preserve actual date offsets; lag zero calls the established CCF estimator.
 r <- as.numeric(stats::ccf(surge[i],flow[j],lag.max=0,plot=FALSE)$acf)
 # Paired 30-day moving blocks preserve short-range serial dependence.
 set.seed(1940+k); n<-length(i); starts<-seq_len(max(1,n-29))
 bs<-replicate(500,{
   ix<-unlist(lapply(sample(starts,ceiling(n/30),replace=TRUE),function(a) seq(a,min(a+29,n))))[seq_len(n)]
   cor(surge[i[ix]],flow[j[ix]],use="complete.obs")
 })
 ci<-quantile(bs,c(.025,.975),na.rm=TRUE)
 data.frame(lag_days=k,r=r,ci_low=ci[1],ci_high=ci[2],n=n)
})
result<-do.call(rbind,rows);path<-out("lag_correlation.csv");write.csv(result,path,row.names=FALSE)
complete(list(output_file=path,confidence=.95,positive_lag="Discharge follows surge",uncertainty="500 paired moving-block bootstrap replicates, 30 paired days; gaps are omitted after aligning by calendar date"))
