import './globals.css';
import type { Metadata } from 'next';
import { Inter } from 'next/font/google';
import { Toaster } from '@/components/ui/toaster';
import { AppProvider } from '@/lib/app-context';
import { AppearanceProvider } from '@/components/appearance-provider';

const inter = Inter({ subsets: ['latin'] });

export const metadata: Metadata = {
  title: 'ECommerce — SKU · Content · Image Management',
  description:
    'Enterprise resource planning for e-commerce',
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en" suppressHydrationWarning>
      <body className={inter.className} suppressHydrationWarning>
        <AppearanceProvider><AppProvider>
          {children}
          <Toaster />
        </AppProvider></AppearanceProvider>
      </body>
    </html>
  );
}
