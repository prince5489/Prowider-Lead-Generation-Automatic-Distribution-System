import { jsonSuccess, handleApiError } from "@/lib/errors";
import { listServices } from "@/services/provider.service";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const services = await listServices();
    return jsonSuccess("Services fetched successfully", { services });
  } catch (error) {
    return handleApiError(error, "GET /api/services");
  }
}
