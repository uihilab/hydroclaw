library(VineCopula)
p<-inputs();d<-read.csv(p$file);d$date<-as.Date(d$date);d$year<-format(d$date,"%Y")
# Annual componentwise block maxima: both maxima belong to the same year, not necessarily the same day.
blocks<-split(d,d$year)
a<-do.call(rbind,lapply(blocks,function(g){
 y<-as.integer(g$year[1]); expected<-as.integer(as.Date(paste0(y+1,"-01-01"))-as.Date(paste0(y,"-01-01")))
 if(nrow(g)/expected<.9)return(NULL)
 data.frame(year=y,surge=max(g$skew_surge_m),discharge=max(g$flow_cfs)*.028316846592)
}))
if(is.null(a)||nrow(a)<10)fail("Fewer than 10 years have 90% paired daily coverage")
n<-nrow(a);u<-rank(a$surge)/(n+1);v<-rank(a$discharge)/(n+1)
families<-c(0,1,2,3,4,5,6)
fit<-BiCopSelect(u,v,familyset=families,selectioncrit="AIC")
periods<-unlist(p$return_periods);prob<-1-1/periods
calc<-function(f){
 C<-BiCopCDF(prob,prob,obj=f)
 cbind(AND=1/pmax(1-2*prob+C,1e-12),OR=1/pmax(1-C,1e-12))
}
est<-calc(fit);set.seed(3719)
boots<-lapply(seq_len(500),function(b)tryCatch({
 ix<-sample.int(n,n,replace=TRUE)
 f<-BiCopSelect(rank(a$surge[ix])/(n+1),rank(a$discharge[ix])/(n+1),familyset=families,selectioncrit="AIC")
 calc(f)
},error=function(e)NULL))
boots<-Filter(Negate(is.null),boots)
if(length(boots)<450)fail("More than 10% copula bootstrap fits failed")
lo<-sapply(seq_along(periods),function(j)apply(do.call(rbind,lapply(boots,function(z)z[j,])),2,quantile,.025))
hi<-sapply(seq_along(periods),function(j)apply(do.call(rbind,lapply(boots,function(z)z[j,])),2,quantile,.975))
result<-data.frame(marginal_return_period_years=periods,AND_years=est[,1],AND_low=lo[1,],AND_high=hi[1,],OR_years=est[,2],OR_low=lo[2,],OR_high=hi[2,])
path<-out("joint_return_periods.csv");write.csv(result,path,row.names=FALSE)
write.csv(a,out("annual_component_maxima.csv"),row.names=FALSE)
complete(list(output_file=path,years=n,family=fit$family,par=fit$par,par2=fit$par2,AIC=fit$AIC,bootstrap_successes=length(boots),definition="Annual componentwise maxima; AND/OR are annual co-exceedance return periods, not same-day compound-event return periods",caution="Stationary annual blocks; marginal periods beyond observed years require extrapolation"))
