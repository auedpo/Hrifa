import { lazy, Suspense, type ComponentType } from 'react';
import { createBrowserRouter, RouterProvider } from 'react-router-dom';
import { NotFoundPage } from './pages/NotFound.page';

function lazyPage<T extends object, K extends keyof T & string>(
  loader: () => Promise<T>,
  exportName: K
) {
  const LazyComponent = lazy(async () => {
    const mod = await loader();
    return { default: mod[exportName] as ComponentType };
  });
  return (
    <Suspense fallback={null}>
      <LazyComponent />
    </Suspense>
  );
}

function lazyScaleExplorer() {
  const LazyScaleExplorer = lazy(async () => {
    const [{ ScaleExplorerPage }, { AudioEngineProvider }] = await Promise.all([
      import('./pages/ScaleExplorer.page'),
      import('./pages/composition-workbench/audio/AudioEngineProvider'),
    ]);
    return {
      default: function ScaleExplorerRoute() {
        return (
          <AudioEngineProvider>
            <ScaleExplorerPage />
          </AudioEngineProvider>
        );
      },
    };
  });
  return (
    <Suspense fallback={null}>
      <LazyScaleExplorer />
    </Suspense>
  );
}

const router = createBrowserRouter(
  [
    {
      path: '/',
      element: lazyPage(() => import('./pages/Home.page'), 'HomePage'),
      errorElement: <NotFoundPage />,
    },
    {
      path: '/username-seeds',
      element: lazyPage(() => import('./pages/UsernameSeeds.page'), 'UsernameSeedsPage'),
      errorElement: <NotFoundPage />,
    },
    {
      path: '/interval-placement',
      element: lazyPage(() => import('./pages/IntervalPlacement.page'), 'IntervalPlacementPage'),
      errorElement: <NotFoundPage />,
    },
    {
      path: '/composition-workbench',
      element: lazyPage(
        () => import('./pages/CompositionWorkbench.page'),
        'CompositionWorkbenchPage'
      ),
      errorElement: <NotFoundPage />,
    },
    {
      path: '/point-construction',
      element: lazyPage(() => import('./pages/PointConstruction.page'), 'PointConstructionPage'),
      errorElement: <NotFoundPage />,
    },
    {
      path: '/radial-growth-tree',
      element: lazyPage(() => import('./pages/RadialGrowthTree.page'), 'RadialGrowthTreePage'),
      errorElement: <NotFoundPage />,
    },
    {
      path: '/segment-tangent-construction',
      element: lazyPage(
        () => import('./pages/SegmentTangentConstruction.page'),
        'SegmentTangentConstructionPage'
      ),
      errorElement: <NotFoundPage />,
    },
    {
      path: '/theme',
      element: lazyPage(() => import('./pages/ThemeEditor.page'), 'ThemeEditorPage'),
      errorElement: <NotFoundPage />,
    },
    {
      path: '/ui',
      element: lazyPage(() => import('./pages/UiShowcase.page'), 'UiShowcasePage'),
      errorElement: <NotFoundPage />,
    },
    {
      path: '/scale-explorer',
      element: lazyScaleExplorer(),
      errorElement: <NotFoundPage />,
    },
    {
      path: '/raga-explorer',
      element: lazyPage(() => import('./pages/RagaExplorer.page'), 'RagaExplorerPage'),
      errorElement: <NotFoundPage />,
    },
    {
      path: '/harmonic-field-lab',
      element: lazyPage(() => import('./pages/HarmonicFieldLab.page'), 'HarmonicFieldLabPage'),
      errorElement: <NotFoundPage />,
    },
    {
      path: '/affine-focus',
      element: lazyPage(() => import('./pages/AffineFocus.page'), 'AffineFocusPage'),
      errorElement: <NotFoundPage />,
    },
    {
      path: '*',
      element: <NotFoundPage />,
    },
  ],
  {
    basename: import.meta.env.BASE_URL.replace(/\/$/, '') || '/',
  }
);

export function Router() {
  return <RouterProvider router={router} />;
}
