import { registerPlugin } from '@capacitor/core';

export interface LiveActivityStartOptions {
  orderId: string;
  orderNumber?: string;
  shopName?: string;
  itemCount?: number;
  status?: string;
  statusTitle: string;
  statusDescription: string;
  progress: number;       // 0.0 to 1.0
  currentStep?: number;   // 1 to 4
  totalSteps?: number;    // default 4
  etaText?: string;
  isCancelled?: boolean;
}

export interface LiveActivityUpdateOptions {
  orderId: string;
  orderNumber?: string;
  shopName?: string;
  status?: string;
  statusTitle: string;
  statusDescription: string;
  progress: number;       // 0.0 to 1.0
  currentStep?: number;   // 1 to 4
  totalSteps?: number;    // default 4
  etaText?: string;
  isCancelled?: boolean;
}

export interface LiveActivityEndOptions {
  orderId?: string;
  immediate?: boolean;
}

export interface LiveActivityPluginPlugin {
  isAvailable(): Promise<{
    available: boolean;
    enabled: boolean;
    platform?: string;
    sdkInt?: number;
    iosVersion?: string;
    frequentPushesEnabled?: boolean;
  }>;

  startActivity(options: LiveActivityStartOptions): Promise<{
    success: boolean;
    orderId?: string;
    activityId?: string;
    updated?: boolean;
  }>;

  updateActivity(options: LiveActivityUpdateOptions): Promise<{
    success: boolean;
    orderId?: string;
    activityId?: string;
  }>;

  endActivity(options?: LiveActivityEndOptions): Promise<{ success: boolean }>;

  getDiagnostics(): Promise<Record<string, unknown>>;
}

export const LiveActivityPlugin = registerPlugin<LiveActivityPluginPlugin>('LiveActivityPlugin');
