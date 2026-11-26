import { useCallback, useEffect, useState } from 'react';

export type AppRoute = 'home' | 'login' | 'extractor' | 'studio' | 'tools';

const VALID_ROUTES = new Set<AppRoute>(['home', 'login', 'extractor', 'studio', 'tools']);

export interface ParsedHashRoute {
  route: AppRoute;
  next: AppRoute | null;
}

function parseCurrentHash(): ParsedHashRoute {
  const raw = window.location.hash || '#/home';
  const cleaned = raw.replace(/^#\/?/, '');
  const [pathPart, queryPart] = cleaned.split('?');
  const normalized = (pathPart || 'home').toLowerCase() as AppRoute;
  const route: AppRoute = VALID_ROUTES.has(normalized) ? normalized : 'home';

  let next: AppRoute | null = null;
  if (queryPart) {
    const params = new URLSearchParams(queryPart);
    const nextParam = (params.get('next') || '').toLowerCase() as AppRoute;
    if (VALID_ROUTES.has(nextParam) && nextParam !== 'login') {
      next = nextParam;
    }
  }
  return { route, next };
}

export function useHashRouter() {
  const [state, setState] = useState<ParsedHashRoute>(() => parseCurrentHash());

  useEffect(() => {
    if (!window.location.hash) {
      window.location.hash = '#/home';
    }
    const handleHashChange = () => {
      setState(parseCurrentHash());
      window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
    };
    window.addEventListener('hashchange', handleHashChange);
    return () => window.removeEventListener('hashchange', handleHashChange);
  }, []);

  const navigate = useCallback((target: AppRoute, options?: { next?: AppRoute }) => {
    const nextQuery = options?.next ? `?next=${options.next}` : '';
    const nextHash = `#/${target}${nextQuery}`;
    if (window.location.hash !== nextHash) {
      window.location.hash = nextHash;
    } else {
      setState(parseCurrentHash());
    }
  }, []);

  return {
    route: state.route,
    nextRoute: state.next,
    navigate,
  };
}
