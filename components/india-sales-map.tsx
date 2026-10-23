
'use client';

import { useEffect, useMemo, useState } from 'react';
import { MapPin } from 'lucide-react';

type Point = [number, number];
type PolygonCoordinates = Point[][];
type MultiPolygonCoordinates = PolygonCoordinates[];

type StateFeature = {
  properties: {
    name: string;
    code?: string;
  };
  geometry: {
    type: 'Polygon' | 'MultiPolygon';
    coordinates: PolygonCoordinates | MultiPolygonCoordinates;
  };
};

type StateMetric = {
  state: string;
  orders: number;
  billed: number;
};

type StateCollection = {
  features: StateFeature[];
};

const normalize = (name: string) =>
  name
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();

const aliases: Record<string, string[]> = {
  'andaman and nicobar islands': [
    'andaman nicobar',
    'andaman and nicobar island',
  ],
  'arunachal pradesh': ['arunanchal pradesh'],
  'dadra and nagar haveli and daman and diu': [
    'dadra nagar haveli',
    'dadra and nagar haveli',
    'daman diu',
    'daman and diu',
  ],
  delhi: [
    'nct of delhi',
    'national capital territory of delhi',
  ],
  'jammu and kashmir': ['jammu kashmir'],
  odisha: ['orissa'],
  puducherry: ['pondicherry'],
  uttarakhand: ['uttaranchal'],
};

function stateKeys(name: string) {
  const key = normalize(name);

  const canonical =
    Object.entries(aliases).find(([, variants]) =>
      variants.some(
        (variant) => normalize(variant) === key,
      ),
    )?.[0] || key;

  return [
    canonical,
    ...(aliases[canonical] || []).map(normalize),
  ];
}

function geometryPolygons(
  feature: StateFeature,
): PolygonCoordinates[] {
  return feature.geometry.type === 'Polygon'
    ? [
        feature.geometry
          .coordinates as PolygonCoordinates,
      ]
    : (feature.geometry
        .coordinates as MultiPolygonCoordinates);
}

function allCoordinates(
  feature: StateFeature,
): Point[] {
  return geometryPolygons(feature).flatMap((polygon) =>
    polygon.flatMap((ring) => ring),
  );
}

function colorForOrders(value: number, max: number) {
  if (value <= 0 || max <= 0) return '#e9eef5';

  const strength = Math.sqrt(value / max);

  const start = [219, 234, 254];
  const end = [0, 92, 170];

  const rgb = start.map((channel, index) =>
    Math.round(
      channel + (end[index] - channel) * strength,
    ),
  );

  return `rgb(${rgb.join(',')})`;
}

const formatCurrency = (value: number) =>
  new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 0,
  }).format(value);

export function IndiaSalesMap({
  data,
  onStateSelect,
}: {
  data: StateMetric[];
  onStateSelect: (state: string) => void;
}) {
  const [collection, setCollection] =
    useState<StateCollection | null>(null);

  const [loadError, setLoadError] =
    useState(false);

  useEffect(() => {
    let active = true;

    fetch('/india-states.geojson')
      .then((response) => {
        if (!response.ok) {
          throw new Error(
            'Could not load map boundaries',
          );
        }

        return response.json();
      })
      .then((json: StateCollection) => {
        if (active) {
          setCollection(json);
        }
      })
      .catch(() => {
        if (active) {
          setLoadError(true);
        }
      });

    return () => {
      active = false;
    };
  }, []);

  const metrics = useMemo(() => {
    const byKey = new Map<string, StateMetric>();

    data
      .filter((metric) => metric.state !== 'Unspecified')
      .forEach((metric) => {
        stateKeys(metric.state).forEach((key) => {
          byKey.set(key, metric);
        });
      });

    return byKey;
  }, [data]);

  const mappedData = data.filter(
    (item) => item.state !== 'Unspecified',
  );

  const maxOrders = Math.max(
    0,
    ...mappedData.map((item) => item.orders),
  );

  const paths = useMemo(() => {
    if (!collection?.features.length) return [];

    const coordinates =
      collection.features.flatMap(allCoordinates);

    const longitudes = coordinates.map(
      ([lon]) =>
        lon * Math.cos((22 * Math.PI) / 180),
    );

    const latitudes = coordinates.map(
      ([, lat]) => lat,
    );

    const minX = Math.min(...longitudes);
    const maxX = Math.max(...longitudes);
    const minY = Math.min(...latitudes);
    const maxY = Math.max(...latitudes);

    const viewWidth = 540;
    const viewHeight = 520;
    const inset = 16;

    const scale = Math.min(
      (viewWidth - inset * 2) /
        (maxX - minX),
      (viewHeight - inset * 2) /
        (maxY - minY),
    );

    const offsetX =
      (viewWidth -
        (maxX - minX) * scale) /
      2;

    const offsetY =
      (viewHeight -
        (maxY - minY) * scale) /
      2;

    const project = ([lon, lat]: Point) => [
      offsetX +
        (lon *
          Math.cos((22 * Math.PI) / 180) -
          minX) *
          scale,
      viewHeight -
        offsetY -
        (lat - minY) * scale,
    ];

    return collection.features.map(
      (feature) => {
        const key =
          stateKeys(feature.properties.name)[0];

        const metric = metrics.get(key);

        const d = geometryPolygons(feature)
          .map((polygon) =>
            polygon
              .map(
                (ring) =>
                  ring
                    .map((point, index) => {
                      const [x, y] =
                        project(point);

                      return `${
                        index === 0 ? 'M' : 'L'
                      }${x.toFixed(1)},${y.toFixed(1)}`;
                    })
                    .join(' ') + ' Z',
              )
              .join(' '),
          )
          .join(' ');

        return {
          feature,
          key,
          metric,
          d,
          fill: colorForOrders(
            metric?.orders || 0,
            maxOrders,
          ),
        };
      },
    );
  }, [
    collection,
    metrics,
    maxOrders,
  ]);

  const mapped = paths.filter(
    (path) =>
      path.metric &&
      path.metric.orders > 0,
  ).length;

  const topStates = [...mappedData]
    .sort(
      (a, b) => b.orders - a.orders,
    )
    .slice(0, 10);

  const totalOrders = mappedData.reduce(
    (sum, item) => sum + item.orders,
    0,
  );

  const totalBilled = mappedData.reduce(
    (sum, item) => sum + item.billed,
    0,
  );

  return (
    <div
      className="
        grid gap-3 p-3 sm:p-4
        lg:grid-cols-[minmax(0,1fr)_18rem]
        xl:grid-cols-[minmax(0,1fr)_20rem]
      "
    >
      {/* MAP */}
      <div
        className="
          relative flex min-h-[360px]
          items-center justify-center
          overflow-hidden rounded-lg
          bg-[#f5f8fc] dark:bg-slate-900/50
        "
      >
        {collection && (
          <svg
            viewBox="0 0 540 520"
            className="
              h-full w-full
              max-h-[460px]
              lg:w-[90%]
              lg:max-w-[460px]
            "
            role="img"
            aria-label="India state map shaded by order volume"
          >
            {paths.map(
              ({
                feature,
                metric,
                d,
                fill,
              }) => (
                <path
                  key={
                    feature.properties.code ||
                    feature.properties.name
                  }
                  d={d}
                  fill={fill}
                  stroke="#ffffff"
                  strokeWidth="1.25"
                  strokeLinejoin="round"
                  className="
                    cursor-pointer
                    transition-[filter,opacity]
                    hover:brightness-90
                    focus:outline-none
                    focus:brightness-90
                  "
                  onClick={() =>
                    metric &&
                    onStateSelect(
                      metric.state,
                    )
                  }
                  role="button"
                  tabIndex={
                    metric ? 0 : -1
                  }
                  aria-label={`${feature.properties.name}: ${
                    metric?.orders.toLocaleString(
                      'en-IN',
                    ) || 0
                  } orders${
                    metric
                      ? ` · ${formatCurrency(
                          metric.billed,
                        )}`
                      : ''
                  }`}
                  onKeyDown={(event) => {
                    if (
                      metric &&
                      (event.key ===
                        'Enter' ||
                        event.key === ' ')
                    ) {
                      event.preventDefault();

                      onStateSelect(
                        metric.state,
                      );
                    }
                  }}
                >
                  <title>
                    {`${feature.properties.name} · ${
                      metric?.orders.toLocaleString(
                        'en-IN',
                      ) || 0
                    } orders${
                      metric
                        ? ` · ${formatCurrency(
                            metric.billed,
                          )}`
                        : ''
                    }`}
                  </title>
                </path>
              ),
            )}
          </svg>
        )}

        {!collection && !loadError && (
          <div className="flex items-center gap-2 text-xs text-muted-foreground">
            <MapPin className="h-4 w-4 animate-pulse" />
            Loading India map…
          </div>
        )}

        {loadError && (
          <div className="px-5 text-center text-xs text-muted-foreground">
            Map boundaries could not be loaded.
            Refresh the page to try again.
          </div>
        )}
      </div>

      {/* RIGHT SIDE TABLE / STATE LIST */}
      <aside className="flex flex-col gap-4 p-2">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
            Orders by state
          </p>

          <p className="mt-1 text-2xl font-semibold tabular-nums">
            {totalOrders.toLocaleString(
              'en-IN',
            )}
          </p>

          <p className="text-xs text-muted-foreground">
            {mapped} states with orders
          </p>

          <p className="mt-1 text-sm font-semibold tabular-nums">
            {formatCurrency(totalBilled)}
          </p>

          <p className="text-[11px] text-muted-foreground">
            Total billed value
          </p>
        </div>

        <div className="space-y-2">
          {topStates.length ? (
            topStates.map((item) => (
              <button
                key={item.state}
                type="button"
                onClick={() =>
                  onStateSelect(
                    item.state,
                  )
                }
                className="
                  flex w-full items-center
                  gap-2 rounded-md
                  px-2 py-2
                  text-left
                  hover:bg-accent/70
                "
              >
                <span
                  className="
                    h-3 w-3 shrink-0
                    rounded-sm
                  "
                  style={{
                    backgroundColor:
                      colorForOrders(
                        item.orders,
                        maxOrders,
                      ),
                  }}
                />

                <span
                  className="
                    min-w-0 flex-1
                    truncate text-xs
                    text-muted-foreground
                  "
                >
                  {item.state}
                </span>

                <div className="shrink-0 text-right">
                  <div className="text-xs font-semibold tabular-nums">
                    {item.orders.toLocaleString(
                      'en-IN',
                    )}{' '}
                    orders
                  </div>

                  <div className="text-[11px] text-muted-foreground tabular-nums">
                    {formatCurrency(
                      item.billed,
                    )}
                  </div>
                </div>
              </button>
            ))
          ) : (
            <p className="text-xs text-muted-foreground">
              No state-level orders in
              this selection.
            </p>
          )}
        </div>

        <div className="mt-auto space-y-2 border-t pt-3">
          <p className="text-[11px] font-medium text-muted-foreground">
            Order volume
          </p>

          <div className="h-2 rounded-full bg-gradient-to-r from-blue-100 via-blue-400 to-blue-800" />

          <div className="flex justify-between text-[10px] text-muted-foreground">
            <span>Low</span>

            <span>
              {maxOrders.toLocaleString(
                'en-IN',
              )}{' '}
              orders
            </span>
          </div>
        </div>
      </aside>
    </div>
  );
}
