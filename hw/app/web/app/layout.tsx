import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import { BuildStamp } from './_components/BuildStamp';
import { TopBar } from './_components/TopBar';
import './globals.css';

// Every page reads the session and the build-stamp at request time (never prerendered at build).
export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export const metadata: Metadata = { title: 'CWN Final Homework' };

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="th">
      <body>
        <TopBar />
        <main>{children}</main>
        <BuildStamp />
      </body>
    </html>
  );
}
