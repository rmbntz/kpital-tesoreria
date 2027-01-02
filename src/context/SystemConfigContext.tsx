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
import type {
  Casilla,
  CreateCasillaInput,
  CurrencyRate,
  SystemConfig,
  SystemConfigPatch,
  UpdateCasillaInput,
  UpsertCurrencyInput,
} from '../types/cash';
import { useAuth } from './AuthContext';

export const DEFAULT_SYSTEM_CONFIG: SystemConfig = {
  nombreNegocio: 'KPITAL',
  subtituloNegocio: 'Tesorería de Caja Única',
  updatedAt: '',
};

interface SystemConfigContextValue {
  config: SystemConfig;
  casillas: Casilla[];
  activeCasillas: Casilla[];
  currencies: CurrencyRate[];
  loadingConfig: boolean;
  simulatedRole?: 'ADMIN' | 'OPERADOR';
  refreshConfig: () => Promise<void>;
  updateConfig: (patch: SystemConfigPatch) => Promise<SystemConfig>;
  upsertCurrency: (input: UpsertCurrencyInput) => Promise<CurrencyRate>;
  createCasilla: (input: CreateCasillaInput) => Promise<Casilla>;
  updateCasilla: (id: string, patch: UpdateCasillaInput) => Promise<Casilla>;
  reorderCasillas: (orderedIds: string[]) => Promise<void>;
  getCasillaById: (id?: string) => Casilla | undefined;
  getCurrencyByCode: (code?: string) => CurrencyRate | undefined;
}

const SystemConfigContext = createContext<SystemConfigContextValue | null>(null);

export function SystemConfigProvider({ children }: { children: ReactNode }) {
  const { user, isTecnico } = useAuth();
  const [config, setConfig] = useState<SystemConfig>(DEFAULT_SYSTEM_CONFIG);
  const [casillas, setCasillas] = useState<Casilla[]>([]);
  const [currencies, setCurrencies] = useState<CurrencyRate[]>([]);
  const [loadingConfig, setLoadingConfig] = useState(false);

  const refreshConfig = useCallback(async () => {
    if (!user || isTecnico) {
      setConfig(DEFAULT_SYSTEM_CONFIG);
      setCasillas([]);
      setCurrencies([]);
      return;
    }
    setLoadingConfig(true);
    try {
      const [nextConfig, nextCasillas, nextCurrencies] = await Promise.all([
        cashService.getSystemConfig(),
        cashService.getCasillas(true),
        cashService.getCurrencies(),
      ]);
      setConfig(nextConfig);
      setCasillas(nextCasillas);
      setCurrencies(nextCurrencies);
    } catch {
      // Silencio defensivo si la migración aún no se aplicó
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

  const upsertCurrency = useCallback(async (input: UpsertCurrencyInput): Promise<CurrencyRate> => {
    const updated = await cashService.upsertCurrency(input);
    const list = await cashService.getCurrencies();
    setCurrencies(list);
    return updated;
  }, []);

  const createCasilla = useCallback(async (input: CreateCasillaInput): Promise<Casilla> => {
    const created = await cashService.createCasilla(input);
    const list = await cashService.getCasillas(true);
    setCasillas(list);
    return created;
  }, []);

  const updateCasilla = useCallback(
    async (id: string, patch: UpdateCasillaInput): Promise<Casilla> => {
      const updated = await cashService.updateCasilla(id, patch);
      const list = await cashService.getCasillas(true);
      setCasillas(list);
      return updated;
    },
    []
  );

  const reorderCasillas = useCallback(async (orderedIds: string[]): Promise<void> => {
    await cashService.reorderCasillas(orderedIds);
    const list = await cashService.getCasillas(true);
    setCasillas(list);
  }, []);

  const activeCasillas = useMemo(
    () => casillas.filter((c) => c.activa).sort((a, b) => a.orden - b.orden),
    [casillas]
  );

  const getCasillaById = useCallback(
    (id?: string) => (id ? casillas.find((c) => c.id === id) : undefined),
    [casillas]
  );

  const getCurrencyByCode = useCallback(
    (code?: string) =>
      code ? currencies.find((m) => m.codigo.toUpperCase() === code.toUpperCase()) : undefined,
    [currencies]
  );

  const value = useMemo<SystemConfigContextValue>(
    () => ({
      config,
      casillas,
      activeCasillas,
      currencies,
      loadingConfig,
      refreshConfig,
      updateConfig,
      upsertCurrency,
      createCasilla,
      updateCasilla,
      reorderCasillas,
      getCasillaById,
      getCurrencyByCode,
    }),
    [
      config,
      casillas,
      activeCasillas,
      currencies,
      loadingConfig,
      refreshConfig,
      updateConfig,
      upsertCurrency,
      createCasilla,
      updateCasilla,
      reorderCasillas,
      getCasillaById,
      getCurrencyByCode,
    ]
  );

  return (
    <SystemConfigContext.Provider value={value}>
      {children}
    </SystemConfigContext.Provider>
  );
}

interface OverrideSystemConfigProviderProps {
  config: SystemConfig;
  casillas: Casilla[];
  currencies: CurrencyRate[];
  simulatedRole?: 'ADMIN' | 'OPERADOR';
  onUpdateConfig: (patch: SystemConfigPatch) => Promise<SystemConfig>;
  onUpsertCurrency: (input: UpsertCurrencyInput) => Promise<CurrencyRate>;
  onCreateCasilla: (input: CreateCasillaInput) => Promise<Casilla>;
  onUpdateCasilla: (id: string, patch: UpdateCasillaInput) => Promise<Casilla>;
  onReorderCasillas: (orderedIds: string[]) => Promise<void>;
  onRefresh: () => Promise<void>;
  children: ReactNode;
}

export function OverrideSystemConfigProvider({
  config,
  casillas,
  currencies,
  simulatedRole,
  onUpdateConfig,
  onUpsertCurrency,
  onCreateCasilla,
  onUpdateCasilla,
  onReorderCasillas,
  onRefresh,
  children,
}: OverrideSystemConfigProviderProps) {
  const activeCasillas = useMemo(
    () => casillas.filter((c) => c.activa).sort((a, b) => a.orden - b.orden),
    [casillas]
  );

  const getCasillaById = useCallback(
    (id?: string) => (id ? casillas.find((c) => c.id === id) : undefined),
    [casillas]
  );

  const getCurrencyByCode = useCallback(
    (code?: string) =>
      code ? currencies.find((m) => m.codigo.toUpperCase() === code.toUpperCase()) : undefined,
    [currencies]
  );

  const value = useMemo<SystemConfigContextValue>(
    () => ({
      config,
      casillas,
      activeCasillas,
      currencies,
      loadingConfig: false,
      simulatedRole,
      refreshConfig: onRefresh,
      updateConfig: onUpdateConfig,
      upsertCurrency: onUpsertCurrency,
      createCasilla: onCreateCasilla,
      updateCasilla: onUpdateCasilla,
      reorderCasillas: onReorderCasillas,
      getCasillaById,
      getCurrencyByCode,
    }),
    [
      config,
      casillas,
      activeCasillas,
      currencies,
      simulatedRole,
      onRefresh,
      onUpdateConfig,
      onUpsertCurrency,
      onCreateCasilla,
      onUpdateCasilla,
      onReorderCasillas,
      getCasillaById,
      getCurrencyByCode,
    ]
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
