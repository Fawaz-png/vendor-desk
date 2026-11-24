import { requireVendorPage } from "@/shared/auth/session";
import {
    listCustomers,
    type CustomerFilterOption,
    type CustomerSortOption,
} from "@/modules/sales/customer-queries";
import { CustomersWorkspace } from "@/modules/sales/components/customers-workspace";

type CustomersPageProps = {
    searchParams: Promise<Record<string, string | string[] | undefined>>;
};

function firstParam(val: string | string[] | undefined): string {
    return Array.isArray(val) ? (val[0] ?? "") : (val ?? "");
}

const VALID_FILTERS: readonly CustomerFilterOption[] = [
    "all",
    "owes",
    "repeat",
];
const VALID_SORTS: readonly CustomerSortOption[] = [
    "recent",
    "most_orders",
    "highest_spend",
    "highest_balance",
    "name_az",
];

export default async function CustomersPage({
    searchParams,
}: CustomersPageProps) {
    const { vendor, role } = await requireVendorPage();
    const params = await searchParams;

    const search = firstParam(params.q).trim();
    const rawFilter = firstParam(params.filter);
    const filter: CustomerFilterOption = (
        VALID_FILTERS as readonly string[]
    ).includes(rawFilter)
        ? (rawFilter as CustomerFilterOption)
        : "all";

    const rawSort = firstParam(params.sort);
    const sort: CustomerSortOption = (VALID_SORTS as readonly string[]).includes(
        rawSort,
    )
        ? (rawSort as CustomerSortOption)
        : "recent";

    const data = await listCustomers(
        { vendorId: vendor.id, role },
        { search: search || undefined, filter, sort },
    );

    return (
        <CustomersWorkspace
            vendor={{ businessName: vendor.businessName }}
            role={role}
            data={data}
            activeFilters={{ search, filter, sort }}
        />
    );
}