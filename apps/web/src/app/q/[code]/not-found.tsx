import { QrCode } from 'lucide-react';

export default function EnquiryNotFound() {
  return (
    <main className="flex min-h-screen items-center justify-center bg-muted/40 p-4">
      <div className="flex max-w-sm flex-col items-center gap-3 rounded-xl border bg-card p-6 text-center">
        <QrCode className="size-10 text-muted-foreground" aria-hidden />
        <h1 className="text-lg font-semibold">This QR code is not active</h1>
        <p className="text-sm text-muted-foreground">
          The campaign may have ended. Please contact the company directly, or scan a current QR code.
        </p>
      </div>
    </main>
  );
}
