export interface ExtraServiceItem {
  id: string;
  name: string;
  price: number;
  duration: number;
}

/**
 * Faz o parse seguro do campo JSON `extraServices` de um agendamento.
 */
export function parseExtraServices(raw?: string | ExtraServiceItem[] | null): ExtraServiceItem[] {
  if (!raw) return [];
  if (Array.isArray(raw)) {
    return raw
      .filter((item) => item && typeof item.name === "string")
      .map((item) => ({
        id: String(item.id || "extra"),
        name: String(item.name),
        price: Number(item.price || 0),
        duration: Number(item.duration || 15),
      }));
  }
  if (typeof raw === "string") {
    try {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        return parseExtraServices(parsed);
      }
    } catch {
      return [];
    }
  }
  return [];
}

/**
 * Enriquece um agendamento de forma idempotente somando os serviços extras ao valor e nome exibidos,
 * preservando `baseService` e `extraServicesList`.
 */
export function enrichAppointmentWithExtras<
  T extends {
    baseService?: { id?: string; name?: string | null; price?: number | null; duration?: number | null } | null;
    service?: { id?: string; name?: string | null; price?: number | null; duration?: number | null } | null;
    user?: { id?: string; name?: string | null; phone?: string | null; email?: string | null } | null;
    walkInName?: string | null;
    serviceId?: string | null;
    extraServices?: string | ExtraServiceItem[] | null;
    extraServicesList?: ExtraServiceItem[] | null;
  }
>(apt: T): T & {
  baseService: { id?: string; name: string; price: number; duration?: number };
  extraServicesList: ExtraServiceItem[];
} {
  const baseService = apt?.baseService
    ? {
        id: apt.baseService.id,
        name: String(apt.baseService.name || "Serviço"),
        price: Number(apt.baseService.price || 0),
        duration: apt.baseService.duration ?? undefined,
      }
    : {
        id: apt?.service?.id || apt?.serviceId || undefined,
        name: String(apt?.service?.name || "Serviço"),
        price: Number(apt?.service?.price || 0),
        duration: apt?.service?.duration ?? undefined,
      };

  const extraServicesList = parseExtraServices(
    apt?.extraServices !== undefined ? apt.extraServices : apt?.extraServicesList
  );

  const extraTotal = extraServicesList.reduce((sum, e) => sum + Number(e.price || 0), 0);
  const totalPrice = Number(baseService.price || 0) + extraTotal;
  const fullName =
    extraServicesList.length > 0
      ? `${baseService.name} + ${extraServicesList.map((e) => e.name).join(" + ")}`
      : baseService.name;

  const displayUser =
    apt?.walkInName && apt.walkInName.trim()
      ? {
          ...(apt?.user || {}),
          name: apt.walkInName.trim(),
        }
      : apt?.user;

  return {
    ...apt,
    ...(displayUser !== undefined ? { user: displayUser } : {}),
    baseService,
    extraServicesList,
    service: {
      ...(apt?.service || {}),
      ...baseService,
      name: fullName,
      price: totalPrice,
    },
  };
}
