import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { cashService } from '../services/cashService';
import type { PaymentMethod, SystemConfig, SystemConfigPatch } from '../types/cash';
import { useAuth } from './AuthContext';

export const DEFAULT_SYSTEM_CONFIG: SystemConfig = {
  nombreNegocio: 'KPITAL',
  subtituloNegocio: 'Tesorería de Caja Única',
  etiquetaUsd: 'Efectivo USD',
  etiquetaVes: 'Efectivo VES',
  etiquetaBoveda: 'Bóveda',
  bovedaEnArqueoOperador: true,
  operadorPuedeSacarBoveda: true,
  updatedAt: '',
};

interface SystemConfigContextValue {
  config: SystemConfig;
  loadingConfig: boolean;
  simulatedRole?: 'ADMIN' | 'OPERADOR';
  refreshConfig: () => Promise<void>;
  updateConfig: (patch: SystemConfigPatch) => Promise<SystemConfig>;
  getMethodLabel: (method: PaymentMethod) => string;
  getMethodLabelsMap: () => Record<PaymentMethod, string>;
}

const SystemConfigContext = createContext<SystemConfigContextValue | null>(null);

export function SystemConfigProvider({ children }: { children: ReactNode }) {
  const { user, isTecnico } = useAuth();
  const [config, setConfig] = useState<SystemConfig>(DEFAULT_SYSTEM_CONFIG);
  const [loadingConfig, setLoadingConfig] = useState(false);

  const refreshConfig = useCallback(async () => {
    if (!user || isTecnico) {
      setConfig(DEFAULT_SYSTEM_CONFIG);
      return;
    }
    setLoadingConfig(true);
    try {
      const next = await cashService.getSystemConfig();
      setConfig(next);
    } catch {
      // Mantener valores por defecto si aún no se ejecutó la migración SQL
      setConfig(DEFAULT_SYSTEM_CONFIG);
    } finally {
      setLoadingConfig(false);
    }
  }, [user, isTecnico]);

  useEffect(() => {
    void refreshConfig();
  }, [refreshConfig]);

  const updateConfig = useCallback(async (patch: SystemConfigPatch): Promise<SystemConfig> => {
    const updated = await cashService.updateSystemConfig(patch);
    setConfig(updated);
    return updated;
  }, []);

  const getMethodLabel = useCallback(
    (method: PaymentMethod): string => {
      if (method === 'EFECTIVO_USD') return config.etiquetaUsd || 'Efectivo USD';
      if (method === 'EFECTIVO_VES') return config.etiquetaVes || 'Efectivo VES';
      return config.etiquetaBoveda || 'Bóveda';
    },
    [config.etiquetaUsd, config.etiquetaVes, config.etiquetaBoveda]
  );

  const getMethodLabelsMap = useCallback(
    (): Record<PaymentMethod, string> => ({
      EFECTIVO_USD: config.etiquetaUsd || 'Efectivo USD',
      EFECTIVO_VES: config.etiquetaVes || 'Efectivo VES',
      BOVEDA: config.etiquetaBoveda || 'Bóveda',
    }),
    [config.etiquetaUsd, config.etiquetaVes, config.etiquetaBoveda]
  );

  const value = useMemo<SystemConfigContextValue>(
    () => ({
      config,
      loadingConfig,
      refreshConfig,
      updateConfig,
      getMethodLabel,
      getMethodLabelsMap,
    }),
    [config, loadingConfig, refreshConfig, updateConfig, getMethodLabel, getMethodLabelsMap]
  );

  return (
    <SystemConfigContext.Provider value={value}>
      {children}
    </SystemConfigContext.Provider>
  );
}

export function OverrideSystemConfigProvider({
  config,
  simulatedRole,
  onUpdate,
  children,
}: {
  config: SystemConfig;
  simulatedRole?: 'ADMIN' | 'OPERADOR';
  onUpdate: (patch: SystemConfigPatch) => Promise<SystemConfig>;
  children: ReactNode;
}) {
  const getMethodLabel = useCallback(
    (method: PaymentMethod): string => {
      if (method === 'EFECTIVO_USD') return config.etiquetaUsd || 'Efectivo USD';
      if (method === 'EFECTIVO_VES') return config.etiquetaVes || 'Efectivo VES';
      return config.etiquetaBoveda || 'Bóveda';
    },
    [config.etiquetaUsd, config.etiquetaVes, config.etiquetaBoveda]
  );

  const getMethodLabelsMap = useCallback(
    (): Record<PaymentMethod, string> => ({
      EFECTIVO_USD: config.etiquetaUsd || 'Efectivo USD',
      EFECTIVO_VES: config.etiquetaVes || 'Efectivo VES',
      BOVEDA: config.etiquetaBoveda || 'Bóveda',
    }),
    [config.etiquetaUsd, config.etiquetaVes, config.etiquetaBoveda]
  );

  const refreshConfig = useCallback(async () => {}, []);

  const value = useMemo<SystemConfigContextValue>(
    () => ({
      config,
      loadingConfig: false,
      simulatedRole,
      refreshConfig,
      updateConfig: onUpdate,
      getMethodLabel,
      getMethodLabelsMap,
    }),
    [config, simulatedRole, refreshConfig, onUpdate, getMethodLabel, getMethodLabelsMap]
  );

  return (
    <SystemConfigContext.Provider value={value}>
      {children}
    </SystemConfigContext.Provider>
  );
}

export function useSystemConfig(): SystemConfigContextValue {
  const ctx = useContext(SystemConfigContext);
  if (!ctx) {
    throw new Error('useSystemConfig debe usarse dentro de SystemConfigProvider.');
  }
  return ctx;
}
