import React from 'react';
import { useAuth } from '../contexts/AuthContext';
import SetupForm from './SetupForm';
import LoginForm from './LoginForm';
import { MarkIcon } from './icons/HydroIcons';

const LoadingScreen = () => (
  <div className="flex min-h-screen items-center justify-center bg-background p-4">
    <div className="flex items-center gap-3 text-foreground">
      <MarkIcon size={30} className="animate-pulse text-primary" />
      <span className="hc-wordmark text-[30px]">HydroClaw</span>
    </div>
  </div>
);

const ProtectedRoute = ({ children }) => {
  const { isLoading, needsSetup, user, error, retryAuthStatus } = useAuth();

  if (isLoading) {
    return <LoadingScreen />;
  }

  if (error?.includes('HydroClaw API') && !user && !needsSetup) {
    return (
      <div className="min-h-screen bg-background flex items-center justify-center p-6">
        <div className="max-w-lg text-center">
          <h1 className="text-2xl font-bold text-foreground mb-3">HydroClaw could not connect</h1>
          <p className="text-muted-foreground mb-5">{error}</p>
          <button className="rounded-md bg-primary px-4 py-2 text-primary-foreground" onClick={retryAuthStatus}>
            Retry connection
          </button>
        </div>
      </div>
    );
  }

  if (needsSetup) {
    return <SetupForm />;
  }

  if (!user) {
    return <LoginForm />;
  }


  return children;
};

export default ProtectedRoute;
