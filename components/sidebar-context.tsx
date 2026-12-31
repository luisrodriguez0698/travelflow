'use client';

import { createContext, useContext, useState, useEffect, ReactNode } from 'react';

interface SidebarContextType {
  collapsed: boolean;
  setCollapsed: (value: boolean) => void;
  mobileOpen: boolean;
  setMobileOpen: (value: boolean) => void;
}

const SidebarContext = createContext<SidebarContextType | undefined>(undefined);

/** Cookie con la preferencia: el servidor dibuja el menu ya en su tamaño (sin brinco al abrir). */
export const SIDEBAR_COOKIE = 'sidebar-collapsed';
const LEGACY_KEY = 'sidebar-collapsed-v2';

const writeCookie = (collapsed: boolean) => {
  document.cookie = `${SIDEBAR_COOKIE}=${collapsed ? '1' : '0'}; path=/; max-age=31536000; samesite=lax`;
};

export function SidebarProvider({ children, initialCollapsed }: { children: ReactNode; initialCollapsed?: boolean }) {
  // De fabrica: solo iconos (el nombre sale al pasar el mouse). Cada quien puede expandirlo y se recuerda
  const [collapsed, setCollapsedState] = useState(initialCollapsed ?? true);
  const [mobileOpen, setMobileOpen] = useState(false);

  // Antes se guardaba solo en el navegador: se pasa a la cookie una sola vez
  useEffect(() => {
    if (initialCollapsed !== undefined) return;
    const saved = localStorage.getItem(LEGACY_KEY);
    const value = saved !== null ? Boolean(JSON.parse(saved)) : true;
    setCollapsedState(value);
    writeCookie(value);
  }, [initialCollapsed]);

  const setCollapsed = (value: boolean) => {
    setCollapsedState(value);
    writeCookie(value);
    localStorage.setItem(LEGACY_KEY, JSON.stringify(value));
  };

  return <SidebarContext.Provider value={{ collapsed, setCollapsed, mobileOpen, setMobileOpen }}>{children}</SidebarContext.Provider>;
}

export function useSidebar() {
  const context = useContext(SidebarContext);
  if (context === undefined) {
    throw new Error('useSidebar must be used within a SidebarProvider');
  }
  return context;
}
