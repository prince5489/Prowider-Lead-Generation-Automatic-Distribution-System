import { EnquiryForm } from "@/components/enquiry/enquiry-form";

export default function RequestServicePage() {
  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl">
          Request a Service
        </h1>
        <p className="mt-1.5 text-sm text-slate-600">
          Submit your requirement below. Our system validates duplicates per service and
          automatically assigns your enquiry to three eligible providers.
        </p>
      </div>
      <EnquiryForm />
    </div>
  );
}
