import './globals.css';
import { Providers } from './providers.js';

export const metadata = {
  title: 'Contentry — headless CMS',
  description: 'Contentry: headless CMS с GraphQL API, мультиязычным контентом, конструктором моделей и вебхуками. Next.js, GraphQL, MongoDB.',
  icons: { icon: `${process.env.NEXT_PUBLIC_BASE_PATH || ''}/favicon.svg` },
};

export const viewport = { themeColor: '#0b0c10' };

export default function RootLayout({ children }) {
  return (
    <html lang="ru">
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="" />
        <link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700;800&family=JetBrains+Mono:wght@400;500&display=swap" rel="stylesheet" />
      </head>
      <body>
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
