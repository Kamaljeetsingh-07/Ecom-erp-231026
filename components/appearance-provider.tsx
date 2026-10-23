'use client';

import { createContext, useContext, useEffect, useState } from 'react';
import { ThemeProvider, useTheme } from 'next-themes';
import { Monitor, Moon, Settings2, Sun } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { DropdownMenu, DropdownMenuContent, DropdownMenuLabel, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';

type Density = 'compact' | 'comfortable';
const AppearanceContext = createContext<{ density: Density; setDensity: (value: Density) => void }>({ density: 'compact', setDensity: () => {} });

export function AppearanceProvider({ children }: { children: React.ReactNode }) {
  const [density, updateDensity] = useState<Density>('compact');
  useEffect(() => {
    try { if (localStorage.getItem('erp-density') === 'comfortable') updateDensity('comfortable'); } catch {}
  }, []);
  useEffect(() => { document.documentElement.dataset.density = density; }, [density]);
  const setDensity = (value: Density) => {
    updateDensity(value);
    try { localStorage.setItem('erp-density', value); } catch {}
  };
  return <ThemeProvider attribute="class" defaultTheme="system" enableSystem disableTransitionOnChange storageKey="erp-theme">
    <AppearanceContext.Provider value={{ density, setDensity }}>{children}</AppearanceContext.Provider>
  </ThemeProvider>;
}

export function AppearanceMenu() {
  const { theme, setTheme } = useTheme();
  const { density, setDensity } = useContext(AppearanceContext);
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  return <DropdownMenu>
    <DropdownMenuTrigger asChild><Button variant="ghost" size="icon" title="Appearance & density" aria-label="Appearance & density"><Settings2 className="h-4 w-4" /></Button></DropdownMenuTrigger>
    <DropdownMenuContent align="end" className="w-56">
      <DropdownMenuLabel>Appearance</DropdownMenuLabel>
      <DropdownMenuRadioGroup value={mounted ? theme : 'system'} onValueChange={setTheme}>
        <DropdownMenuRadioItem value="light"><Sun className="mr-2 h-4 w-4" />Light</DropdownMenuRadioItem>
        <DropdownMenuRadioItem value="dark"><Moon className="mr-2 h-4 w-4" />Dark</DropdownMenuRadioItem>
        <DropdownMenuRadioItem value="system"><Monitor className="mr-2 h-4 w-4" />System</DropdownMenuRadioItem>
      </DropdownMenuRadioGroup>
      <DropdownMenuSeparator />
      <DropdownMenuLabel>Desktop density</DropdownMenuLabel>
      <DropdownMenuRadioGroup value={density} onValueChange={(value) => setDensity(value as Density)}>
        <DropdownMenuRadioItem value="compact">Compact</DropdownMenuRadioItem>
        <DropdownMenuRadioItem value="comfortable">Comfortable</DropdownMenuRadioItem>
      </DropdownMenuRadioGroup>
      <p className="px-2 py-2 text-xs text-muted-foreground">Touch screens use larger controls automatically.</p>
    </DropdownMenuContent>
  </DropdownMenu>;
}
