import type { Metadata } from 'next';
import { headers } from 'next/headers';
import { notFound } from 'next/navigation';
import { Suspense, type CSSProperties } from 'react';
import { EnquiryForm } from '@/components/qr/enquiry-form';
import { Skeleton } from '@/components/ui/skeleton';
import { ApiError, publicApi } from '@/lib/api';
import type { PublicForm } from '@/lib/types';
import { submitEnquiry } from './actions';

export const metadata: Metadata = { title: 'Enquiry', robots: { index: false, follow: false } };

// Text colours for the admin-chosen accent, picked for contrast (WCAG relative luminance).
const ON_LIGHT = 'oklch(0.21 0.006 285.885)'; // ds-allow-hardcode
const ON_DARK = 'oklch(0.985 0 0)'; // ds-allow-hardcode

function accentStyle(hex: string | null): CSSProperties | undefined {
  if (!hex || !/^#[0-9a-f]{6}$/i.test(hex)) return undefined;
  const channel = (offset: number) => {
    const value = parseInt(hex.slice(offset, offset + 2), 16) / 255;
    return value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  };
  const luminance = 0.2126 * channel(1) + 0.7152 * channel(3) + 0.0722 * channel(5);
  return { '--accent-bg': hex, '--accent-fg': luminance > 0.179 ? ON_LIGHT : ON_DARK } as CSSProperties;
}

export default function EnquiryPage({ params, searchParams }: PageProps<'/q/[code]'>) {
  return (
    <main className="min-h-screen bg-muted/40">
      <Suspense
        fallback={
          <div className="mx-auto flex max-w-md flex-col gap-4 px-4 py-8">
            <Skeleton className="h-24 w-full" />
            <Skeleton className="h-96 w-full" />
          </div>
        }
      >
        <Landing params={params} searchParams={searchParams} />
      </Suspense>
    </main>
  );
}

async function Landing({
  params,
  searchParams,
}: {
  params: PageProps<'/q/[code]'>['params'];
  searchParams: PageProps<'/q/[code]'>['searchParams'];
}) {
  const [{ code }, query, h] = await Promise.all([params, searchParams, headers()]);
  if (!/^[a-zA-Z0-9]{6,16}$/.test(code)) notFound();
  const preview = query.preview === '1' || query.preview === 'true';
  let form: PublicForm;
  try {
    form = await publicApi<PublicForm>(`/public/qr/${code}`, {
      query: { preview: preview ? 'true' : undefined },
      forwardedFor: h.get('x-forwarded-for') ?? undefined,
      userAgent: h.get('user-agent') ?? undefined,
    });
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) notFound();
    throw error;
  }
  const style = accentStyle(form.landing.brandColor);

  return (
    <div className="mx-auto flex max-w-md flex-col gap-5 px-4 pt-6 pb-10">
      <header className="flex flex-col gap-3">
        <div
          className="h-1.5 w-16 rounded-full bg-[var(--accent-bg,var(--color-primary))]"
          style={style}
          aria-hidden
        />
        <p className="text-sm font-medium text-muted-foreground">{form.organizationName}</p>
        <h1 className="text-2xl leading-tight font-semibold tracking-tight">{form.landing.title}</h1>
        {form.landing.description ? (
          <p className="text-base text-muted-foreground">{form.landing.description}</p>
        ) : null}
      </header>

      {form.product ? (
        <section className="rounded-xl border bg-card p-4" aria-labelledby="product-heading">
          <h2 id="product-heading" className="font-semibold">
            {form.product.name}
          </h2>
          {form.product.description ? (
            <p className="mt-1 text-sm text-muted-foreground">{form.product.description}</p>
          ) : null}
          {form.product.specifications.length > 0 ? (
            <dl className="mt-3 grid grid-cols-2 gap-x-3 gap-y-1 text-sm">
              {form.product.specifications.map((spec) => (
                <div key={spec.attribute} className="contents">
                  <dt className="text-muted-foreground">{spec.attribute}</dt>
                  <dd>
                    {spec.value}
                    {spec.unit ? ` ${spec.unit}` : ''}
                  </dd>
                </div>
              ))}
            </dl>
          ) : null}
        </section>
      ) : null}

      <section className="rounded-xl border bg-card p-4 shadow-sm" aria-label="Enquiry form">
        <EnquiryForm
          action={submitEnquiry.bind(null, form.code)}
          fields={form.landing.fields}
          formToken={form.formToken}
          unit={form.product?.unit}
          organizationName={form.organizationName}
          accentStyle={
            style ??
            ({
              '--accent-bg': 'var(--color-primary)',
              '--accent-fg': 'var(--color-primary-foreground)',
            } as CSSProperties)
          }
          preview={preview}
        />
      </section>
    </div>
  );
}
