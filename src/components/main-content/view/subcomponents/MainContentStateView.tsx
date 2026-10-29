import { Folder } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import MobileMenuButton from './MobileMenuButton';
import type { MainContentStateViewProps } from '../../types/types';

export default function MainContentStateView({ mode, isMobile, onMenuClick }: MainContentStateViewProps) {
  const { t } = useTranslation();

  const isLoading = mode === 'loading';

  return (
    <div className="h-full flex flex-col">
      {isMobile && (
        <div className="bg-background/80 backdrop-blur-sm border-b border-border/50 p-2 sm:p-3 pwa-header-safe flex-shrink-0">
          <MobileMenuButton onMenuClick={onMenuClick} compact />
        </div>
      )}

      {isLoading ? (
        <div className="flex-1 flex items-center justify-center">
          {/* A water line rising and falling (the frame's loading mark). */}
          <div className="hc-caps flex flex-col items-center gap-3 text-[13px] text-muted-foreground">
            <svg width="120" height="18" viewBox="0 0 120 18" aria-hidden="true">
              <path d="M0 9 C10 3 20 3 30 9 S50 15 60 9 S80 3 90 9 S110 15 120 9 S140 3 150 9 S170 15 180 9" fill="none" stroke="hsl(var(--primary))" strokeWidth="1.5">
                <animateTransform attributeName="transform" type="translate" values="0 0;-60 0" dur="1.6s" repeatCount="indefinite" />
              </path>
            </svg>
            <span>{t('mainContent.settingUpWorkspace')}</span>
          </div>
        </div>
      ) : (
        <div className="flex-1 flex items-center justify-center">
          <div className="text-center max-w-md mx-auto px-6">
            <div className="w-14 h-14 mx-auto mb-5 bg-muted/50 rounded-2xl flex items-center justify-center">
              <Folder className="w-7 h-7 text-muted-foreground" />
            </div>
            <h2 className="text-xl font-semibold mb-2 text-foreground">{t('mainContent.chooseProject')}</h2>
            <p className="text-sm text-muted-foreground mb-5 leading-relaxed">{t('mainContent.selectProjectDescription')}</p>
            <div className="bg-primary/5 rounded-xl p-3.5 border border-primary/10">
              <p className="text-sm text-primary">
                <strong>{t('mainContent.tip')}:</strong> {isMobile ? t('mainContent.createProjectMobile') : t('mainContent.createProjectDesktop')}
              </p>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
