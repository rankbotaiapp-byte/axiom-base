import type {
  AccessMode,
  Appointment,
  Billing,
  Employee,
  PaymentSetup,
  Service,
  Shop,
  ShopNotice,
} from "@/lib/axiom/types";

/** Shop-owner desk payload — shared by API route and admin UI. */
export type OperatorDeskPayload = {
  mode: AccessMode;
  shop: Shop;
  appointments: Appointment[];
  billing: Billing | null;
  services: Service[];
  employees: Employee[];
  notices: ShopNotice[];
  notifyEmail: string;
  notifyPhone: string;
  notifySmsEnabled: boolean;
  notifyEmailEnabled: boolean;
  notificationPhone: string;
  notificationEmail: string;
  payments: PaymentSetup;
  platformDesk?: boolean;
};