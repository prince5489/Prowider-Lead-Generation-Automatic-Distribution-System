"use client";

import { useRef, useState, type FormEvent } from "react";
import { CheckCircle2, Clock, AlertCircle, Loader2, Send } from "lucide-react";
import { toast } from "sonner";
import { useServices } from "@/hooks/use-prowider";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input, Label, Select, Textarea } from "@/components/ui/form-controls";
import { Badge } from "@/components/ui/badge";

interface FormFields {
  customerName: string;
  mobileNumber: string;
  city: string;
  serviceId: string;
  description: string;
}

type FieldErrors = Partial<Record<keyof FormFields, string>>;

interface SubmissionOutcome {
  lead: {
    id: string;
    serviceName: string;
    mobileNumber: string;
    status: "ALLOCATED" | "PENDING_ALLOCATION";
    pendingReason: string | null;
  };
  allocation: {
    status: "ALLOCATED" | "PENDING_ALLOCATION";
    assignedProviders: Array<{ providerId: string; providerName: string }>;
    pendingReason: string | null;
  };
}

function validateClientFields(values: FormFields): FieldErrors {
  const errors: FieldErrors = {};
  if (values.customerName.trim().length < 2) {
    errors.customerName = "Enter a customer name with at least 2 characters.";
  } else if (values.customerName.trim().length > 120) {
    errors.customerName = "Customer name must be 120 characters or fewer.";
  }

  const strippedPhone = values.mobileNumber.trim().replace(/[\s\-().]/g, "");
  if (!/^\+?\d{10,15}$/.test(strippedPhone)) {
    errors.mobileNumber = "Enter a valid 10–15 digit mobile number (e.g. 9876543210).";
  }

  if (values.city.trim().length < 2) {
    errors.city = "Enter a city name with at least 2 characters.";
  } else if (values.city.trim().length > 80) {
    errors.city = "City must be 80 characters or fewer.";
  }

  if (!values.serviceId.trim()) {
    errors.serviceId = "Please choose a service from the list.";
  }

  if (values.description.trim().length < 5) {
    errors.description = "Provide a brief description (at least 5 characters).";
  } else if (values.description.trim().length > 1500) {
    errors.description = "Description must be 1500 characters or fewer.";
  }

  return errors;
}

export function EnquiryForm() {
  const servicesQuery = useServices();
  const [values, setValues] = useState<FormFields>({
    customerName: "",
    mobileNumber: "",
    city: "",
    serviceId: "",
    description: "",
  });
  const [errors, setErrors] = useState<FieldErrors>({});
  const [touched, setTouched] = useState<Partial<Record<keyof FormFields, boolean>>>({});
  const [submitting, setSubmitting] = useState(false);
  const [serverError, setServerError] = useState<{ code: string; message: string } | null>(null);
  const [outcome, setOutcome] = useState<SubmissionOutcome | null>(null);

  const nameRef = useRef<HTMLInputElement>(null);
  const mobileRef = useRef<HTMLInputElement>(null);
  const cityRef = useRef<HTMLInputElement>(null);
  const serviceRef = useRef<HTMLSelectElement>(null);
  const descRef = useRef<HTMLTextAreaElement>(null);

  function setField<K extends keyof FormFields>(key: K, val: FormFields[K]) {
    setValues((prev) => ({ ...prev, [key]: val }));
    // Clear existing field error actively while typing (non-intrusive UX)
    if (errors[key]) {
      setErrors((prev) => ({ ...prev, [key]: undefined }));
    }
    if (serverError) setServerError(null);
  }

  function handleBlur(key: keyof FormFields) {
    setTouched((prev) => ({ ...prev, [key]: true }));
    const fieldErr = validateClientFields(values)[key];
    setErrors((prev) => ({ ...prev, [key]: fieldErr }));
  }

  function focusFirstError(fieldErrors: FieldErrors) {
    if (fieldErrors.customerName) nameRef.current?.focus();
    else if (fieldErrors.mobileNumber) mobileRef.current?.focus();
    else if (fieldErrors.city) cityRef.current?.focus();
    else if (fieldErrors.serviceId) serviceRef.current?.focus();
    else if (fieldErrors.description) descRef.current?.focus();
  }

  async function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setServerError(null);
    setOutcome(null);

    const validationErrors = validateClientFields(values);
    if (Object.keys(validationErrors).length > 0) {
      setErrors(validationErrors);
      setTouched({
        customerName: true,
        mobileNumber: true,
        city: true,
        serviceId: true,
        description: true,
      });
      focusFirstError(validationErrors);
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch("/api/leads", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          customerName: values.customerName.trim(),
          mobileNumber: values.mobileNumber.trim(),
          city: values.city.trim(),
          serviceId: values.serviceId,
          description: values.description.trim(),
        }),
      });

      const json = await res.json();

      if (!res.ok || !json.success) {
        const code = json?.error?.code ?? "SUBMIT_FAILED";
        const message = json?.error?.message ?? "Could not submit enquiry.";
        const apiFieldErrors = json?.error?.details?.fieldErrors as
          | Record<string, string[]>
          | undefined;
        if (apiFieldErrors) {
          const mapped: FieldErrors = {};
          for (const [k, msgs] of Object.entries(apiFieldErrors)) {
            if (msgs?.[0]) mapped[k as keyof FormFields] = msgs[0];
          }
          setErrors(mapped);
          focusFirstError(mapped);
        }
        setServerError({ code, message });
        toast.error(code === "DUPLICATE_ENQUIRY" ? "Duplicate enquiry rejected" : message);
        return;
      }

      const data = json.data as SubmissionOutcome;
      setOutcome(data);
      if (data.allocation.status === "ALLOCATED") {
        toast.success("Enquiry allocated to 3 providers.");
      } else {
        toast.warning("Enquiry saved as pending allocation.");
      }

      setValues({
        customerName: "",
        mobileNumber: "",
        city: "",
        serviceId: "",
        description: "",
      });
      setErrors({});
      setTouched({});
    } catch {
      const msg = "Network error while submitting enquiry. Please retry.";
      setServerError({ code: "NETWORK_ERROR", message: msg });
      toast.error(msg);
    } finally {
      setSubmitting(false);
    }
  }

  const services = servicesQuery.data?.services ?? [];

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader>
          <CardTitle id="enquiry-form-heading">Service Enquiry Details</CardTitle>
          <CardDescription>
            Same mobile number can request different services, but duplicate requests for the same
            service are rejected.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form
            aria-labelledby="enquiry-form-heading"
            onSubmit={handleSubmit}
            method="POST"
            noValidate
            className="space-y-5"
          >
            <div className="space-y-1.5">
              <Label htmlFor="customerName">
                Customer Name <span aria-hidden="true" className="text-red-600">*</span>
              </Label>
              <Input
                ref={nameRef}
                id="customerName"
                name="customerName"
                type="text"
                autoComplete="name"
                enterKeyHint="next"
                required
                maxLength={120}
                value={values.customerName}
                onChange={(e) => setField("customerName", e.target.value)}
                onBlur={() => handleBlur("customerName")}
                aria-invalid={errors.customerName ? "true" : "false"}
                aria-describedby={errors.customerName ? "customerName-error" : undefined}
                placeholder="e.g. Aarav Sharma"
              />
              {touched.customerName && errors.customerName && (
                <p id="customerName-error" className="text-xs font-medium text-red-600">
                  Error: {errors.customerName}
                </p>
              )}
            </div>

            <div className="grid gap-5 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="mobileNumber">
                  Mobile Number <span aria-hidden="true" className="text-red-600">*</span>
                </Label>
                <p id="mobileNumber-hint" className="text-xs text-slate-500">
                  10 digits (formatting like +91 or dashes is normalized automatically).
                </p>
                <Input
                  ref={mobileRef}
                  id="mobileNumber"
                  name="mobileNumber"
                  type="tel"
                  inputMode="tel"
                  autoComplete="tel"
                  enterKeyHint="next"
                  required
                  maxLength={20}
                  value={values.mobileNumber}
                  onChange={(e) => setField("mobileNumber", e.target.value)}
                  onBlur={() => handleBlur("mobileNumber")}
                  aria-invalid={errors.mobileNumber ? "true" : "false"}
                  aria-describedby={
                    errors.mobileNumber
                      ? "mobileNumber-hint mobileNumber-error"
                      : "mobileNumber-hint"
                  }
                  placeholder="9999999999"
                />
                {touched.mobileNumber && errors.mobileNumber && (
                  <p id="mobileNumber-error" className="text-xs font-medium text-red-600">
                    Error: {errors.mobileNumber}
                  </p>
                )}
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="city">
                  City <span aria-hidden="true" className="text-red-600">*</span>
                </Label>
                <p className="text-xs text-slate-500" aria-hidden="true">
                  City where the service is needed.
                </p>
                <Input
                  ref={cityRef}
                  id="city"
                  name="city"
                  type="text"
                  autoComplete="address-level2"
                  enterKeyHint="next"
                  required
                  maxLength={80}
                  value={values.city}
                  onChange={(e) => setField("city", e.target.value)}
                  onBlur={() => handleBlur("city")}
                  aria-invalid={errors.city ? "true" : "false"}
                  aria-describedby={errors.city ? "city-error" : undefined}
                  placeholder="e.g. Mumbai"
                />
                {touched.city && errors.city && (
                  <p id="city-error" className="text-xs font-medium text-red-600">
                    Error: {errors.city}
                  </p>
                )}
              </div>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="serviceId">
                Service Type <span aria-hidden="true" className="text-red-600">*</span>
              </Label>
              <Select
                ref={serviceRef}
                id="serviceId"
                name="serviceId"
                required
                value={values.serviceId}
                onChange={(e) => setField("serviceId", e.target.value)}
                onBlur={() => handleBlur("serviceId")}
                disabled={servicesQuery.isLoading}
                aria-invalid={errors.serviceId ? "true" : "false"}
                aria-describedby={errors.serviceId ? "serviceId-error" : undefined}
              >
                <option value="">
                  {servicesQuery.isLoading ? "Loading services..." : "Select a service"}
                </option>
                {services.map((svc) => (
                  <option key={svc.id} value={svc.id}>
                    {svc.name}
                  </option>
                ))}
              </Select>
              {servicesQuery.isError && (
                <p className="text-xs font-medium text-red-600">
                  Unable to load services from database. Please verify database connectivity.
                </p>
              )}
              {touched.serviceId && errors.serviceId && (
                <p id="serviceId-error" className="text-xs font-medium text-red-600">
                  Error: {errors.serviceId}
                </p>
              )}
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="description">
                Description of the Requirement{" "}
                <span aria-hidden="true" className="text-red-600">*</span>
              </Label>
              <Textarea
                ref={descRef}
                id="description"
                name="description"
                required
                maxLength={1500}
                value={values.description}
                onChange={(e) => setField("description", e.target.value)}
                onBlur={() => handleBlur("description")}
                aria-invalid={errors.description ? "true" : "false"}
                aria-describedby={errors.description ? "description-error" : "description-hint"}
                placeholder="Describe your requirement, preferred timeline, and relevant details..."
              />
              <div className="flex items-center justify-between text-xs text-slate-500">
                <span id="description-hint">5 to 1500 characters</span>
                <span>{values.description.length}/1500</span>
              </div>
              {touched.description && errors.description && (
                <p id="description-error" className="text-xs font-medium text-red-600">
                  Error: {errors.description}
                </p>
              )}
            </div>

            <Button type="submit" size="lg" disabled={submitting} className="w-full">
              {submitting ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                  Submitting &amp; Allocating...
                </>
              ) : (
                <>
                  <Send className="h-4 w-4" aria-hidden="true" />
                  Submit Enquiry
                </>
              )}
            </Button>
          </form>
        </CardContent>
      </Card>

      <div aria-live="polite" role="status">
        {serverError && (
          <Card className="border-red-200 bg-red-50">
            <CardContent className="flex items-start gap-3 p-5">
              <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-red-600" aria-hidden="true" />
              <div className="space-y-1 text-sm">
                <p className="font-semibold text-red-900">
                  Submission Rejected ({serverError.code})
                </p>
                <p className="text-red-800">{serverError.message}</p>
              </div>
            </CardContent>
          </Card>
        )}

        {outcome && outcome.allocation.status === "ALLOCATED" && (
          <Card className="border-emerald-200 bg-emerald-50">
            <CardContent className="flex items-start gap-3 p-5">
              <CheckCircle2
                className="mt-0.5 h-5 w-5 shrink-0 text-emerald-600"
                aria-hidden="true"
              />
              <div className="space-y-2 text-sm">
                <div className="flex flex-wrap items-center gap-2">
                  <p className="font-semibold text-emerald-950">
                    Enquiry Allocated Successfully
                  </p>
                  <Badge variant="success">ALLOCATED</Badge>
                </div>
                <p className="text-emerald-900">
                  Lead <span className="font-mono text-xs">{outcome.lead.id}</span> for{" "}
                  <strong>{outcome.lead.serviceName}</strong> ({outcome.lead.mobileNumber}) has
                  been assigned to:
                </p>
                <div className="flex flex-wrap gap-2">
                  {outcome.allocation.assignedProviders.map((p) => (
                    <Badge key={p.providerId} variant="default">
                      {p.providerName}
                    </Badge>
                  ))}
                </div>
              </div>
            </CardContent>
          </Card>
        )}

        {outcome && outcome.allocation.status === "PENDING_ALLOCATION" && (
          <Card className="border-amber-200 bg-amber-50">
            <CardContent className="flex items-start gap-3 p-5">
              <Clock className="mt-0.5 h-5 w-5 shrink-0 text-amber-600" aria-hidden="true" />
              <div className="space-y-1.5 text-sm">
                <div className="flex flex-wrap items-center gap-2">
                  <p className="font-semibold text-amber-950">
                    Enquiry Saved – Pending Allocation
                  </p>
                  <Badge variant="warning">PENDING_ALLOCATION</Badge>
                </div>
                <p className="text-amber-900">
                  Lead <span className="font-mono text-xs">{outcome.lead.id}</span> was saved safely
                  with zero assignments and no quota consumed.
                </p>
                {outcome.allocation.pendingReason && (
                  <p className="rounded bg-amber-100/80 px-2.5 py-1.5 font-mono text-xs text-amber-950">
                    {outcome.allocation.pendingReason}
                  </p>
                )}
              </div>
            </CardContent>
          </Card>
        )}
      </div>
    </div>
  );
}
