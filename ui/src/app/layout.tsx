import type {Metadata} from 'next';
import type {ReactNode} from 'react';
import {ToastProvider} from '@/components/ui/toast';
import './globals.css';

const THEME_BOOTSTRAP_SCRIPT = `(function(){try{var saved=localStorage.getItem('deeptest.theme');var dark=saved==='dark'||(!saved&&window.matchMedia('(prefers-color-scheme: dark)').matches);document.documentElement.classList.toggle('dark',dark);}catch(error){}})();`;

export const metadata: Metadata = {
  title: 'DeepTest · 项目管理',
  description: 'DeepTest 平台项目与成员管理控制台',
  icons: {
    icon: [
      {url: '/favicon.svg', type: 'image/svg+xml'},
      {url: '/favicon-32.png', sizes: '32x32', type: 'image/png'},
    ],
    shortcut: '/favicon.ico',
  },
};

export default function RootLayout({children}: {children: ReactNode}): React.JSX.Element {
  return (
    <html lang="zh-CN" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{__html: THEME_BOOTSTRAP_SCRIPT}} />
      </head>
      <body>
        <ToastProvider>{children}</ToastProvider>
      </body>
    </html>
  );
}
