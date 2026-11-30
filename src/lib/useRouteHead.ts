import { useEffect } from 'react';
import { SITE_URL } from './site';

// Keep SPA navigation metadata in sync with the route-aware initial document.
export function useRouteHead(path: string, title: string, description: string, image?: string) {
  useEffect(() => {
    const url = `${SITE_URL}${path}`;
    const values: [string, string, string][] = [
      ['link[rel="canonical"]', 'href', url],
      ['meta[name="description"]', 'content', description],
      ['meta[property="og:title"]', 'content', title],
      ['meta[property="og:description"]', 'content', description],
      ['meta[property="og:url"]', 'content', url],
      ['meta[property="og:type"]', 'content', 'website'],
      ['meta[name="twitter:title"]', 'content', title],
      ['meta[name="twitter:description"]', 'content', description],
    ];
    if (image) {
      values.push(['meta[property="og:image"]', 'content', image]);
      values.push(['meta[name="twitter:image"]', 'content', image]);
    }
    const oldTitle = document.title;
    const restore: (() => void)[] = [];
    document.title = title;
    for (const [selector, attribute, value] of values) {
      const element = document.head.querySelector(selector);
      if (!element) continue;
      const previous = element.getAttribute(attribute);
      element.setAttribute(attribute, value);
      restore.push(() => previous === null ? element.removeAttribute(attribute) : element.setAttribute(attribute, previous));
    }
    return () => {
      document.title = oldTitle;
      restore.forEach(fn => fn());
    };
  }, [path, title, description, image]);
}
