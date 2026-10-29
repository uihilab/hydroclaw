import React, { useState, useEffect } from 'react';
import { cn } from '../lib/utils';

function ClaudeStatus({ status, onAbort, isLoading, provider = 'claude' }) {
  const [elapsedTime, setElapsedTime] = useState(0);
  const [animationPhase, setAnimationPhase] = useState(0);
  // Update elapsed time every second
  useEffect(() => {
    if (!isLoading) {
      setElapsedTime(0);
      return;
    }

    const startTime = Date.now();

    const timer = setInterval(() => {
      setElapsedTime(Math.floor((Date.now() - startTime) / 1000));
    }, 1000);

    return () => clearInterval(timer);
  }, [isLoading]);

  // Animate the status indicator
  useEffect(() => {
    if (!isLoading) return;

    const timer = setInterval(() => {
      setAnimationPhase(prev => (prev + 1) % 4);
    }, 500);

    return () => clearInterval(timer);
  }, [isLoading]);

  // Don't show if loading is false
  // Note: showThinking only controls the reasoning accordion in messages, not this processing indicator
  if (!isLoading) return null;
  
  // Clever action words that cycle
  const actionWords = ['Thinking', 'Processing', 'Analyzing', 'Working', 'Computing', 'Reasoning'];
  const actionIndex = Math.floor(elapsedTime / 3) % actionWords.length;
  
  // Parse status data
  const statusText = status?.text || actionWords[actionIndex];
  const canInterrupt = status?.can_interrupt !== false;
  
  // Animation characters
  const spinners = ['✻', '✹', '✸', '✶'];
  const currentSpinner = spinners[animationPhase];
  
  const tokens = status?.tokens || 0;

  return (
    <div className="inline-flex items-center gap-2 bg-gray-800 dark:bg-gray-900 text-white rounded-lg px-3 py-1.5 border border-gray-700 dark:border-gray-800 shadow-sm animate-in fade-in duration-200">
      <span className={cn(
        "text-base transition-all duration-500 flex-shrink-0",
        animationPhase % 2 === 0 ? "text-blue-400 scale-110" : "text-blue-300"
      )}>
        {currentSpinner}
      </span>
      <span className="font-medium text-sm truncate max-w-[100px] sm:max-w-none">{statusText}...</span>
      <span className="text-gray-400 text-sm flex-shrink-0">({elapsedTime}s)</span>
      {tokens > 0 && (
        <>
          <span className="text-gray-500">·</span>
          <span className="text-gray-300 text-sm flex-shrink-0" title="Tokens used so far in this turn">
            {tokens >= 1000 ? `${(tokens / 1000).toFixed(tokens >= 100000 ? 0 : 1)}k` : tokens} tokens
          </span>
        </>
      )}
      {canInterrupt && onAbort && (
        <button
          onClick={onAbort}
          className="ml-1 text-xs bg-red-600 hover:bg-red-700 active:bg-red-800 text-white px-2 py-1 rounded-md transition-colors flex items-center gap-1 flex-shrink-0 font-medium"
        >
          <svg className="w-3 h-3" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
          </svg>
          Stop
        </button>
      )}
    </div>
  );
}

export default ClaudeStatus;