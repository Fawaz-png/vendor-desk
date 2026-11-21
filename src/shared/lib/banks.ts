export type BankInstitution = {
    name: string;
    code: string;
    type: "BANK" | "MOBILE_MONEY";
    popular: boolean;
};

const POPULAR_BANK_CODES = new Set([
    "058", // GTBank
    "999992", // OPay
    "50515", // Moniepoint
    "50211", // Kuda
    "999991", // PalmPay
    "044", // Access Bank
    "057", // Zenith Bank
    "033", // UBA
    "011", // First Bank
    "035", // Wema Bank
]);

const MOBILE_MONEY_CODES = new Set([
    "999992", // OPay
    "999991", // PalmPay
    "50515", // Moniepoint
    "50211", // Kuda
    "565", // Carbon
    "51318", // FairMoney
    "566", // VFD
    "125", // Rubies
    "51310", // Sparkle
]);

const FALLBACK_BANKS: BankInstitution[] = [
    { name: "Guaranty Trust Bank (GTBank)", code: "058", type: "BANK", popular: true },
    { name: "OPay", code: "999992", type: "MOBILE_MONEY", popular: true },
    { name: "Moniepoint MFB", code: "50515", type: "MOBILE_MONEY", popular: true },
    { name: "Kuda Bank", code: "50211", type: "MOBILE_MONEY", popular: true },
    { name: "PalmPay", code: "999991", type: "MOBILE_MONEY", popular: true },
    { name: "Access Bank", code: "044", type: "BANK", popular: true },
    { name: "Zenith Bank", code: "057", type: "BANK", popular: true },
    { name: "United Bank for Africa (UBA)", code: "033", type: "BANK", popular: true },
    { name: "First Bank of Nigeria", code: "011", type: "BANK", popular: true },
    { name: "Wema Bank", code: "035", type: "BANK", popular: true },
    { name: "Fidelity Bank", code: "070", type: "BANK", popular: false },
    { name: "First City Monument Bank (FCMB)", code: "214", type: "BANK", popular: false },
    { name: "Stanbic IBTC Bank", code: "221", type: "BANK", popular: false },
    { name: "Sterling Bank", code: "232", type: "BANK", popular: false },
    { name: "Union Bank of Nigeria", code: "032", type: "BANK", popular: false },
    { name: "Ecobank Nigeria", code: "050", type: "BANK", popular: false },
    { name: "Providus Bank", code: "101", type: "BANK", popular: false },
];

type PaystackBankRow = {
    name: string;
    code: string;
    type?: string;
    active?: boolean;
};

/**
 * Fetches active Nigerian banks from Paystack (cached 24h on the server).
 * Falls back cleanly if PAYSTACK_SECRET_KEY is not set or the API is unreachable.
 */
export async function getNigerianBanks(): Promise<{
    banks: BankInstitution[];
    source: "paystack" | "fallback";
}> {
    const apiKey = process.env.PAYSTACK_SECRET_KEY;
    if (!apiKey) {
        return { banks: FALLBACK_BANKS, source: "fallback" };
    }

    try {
        const res = await fetch(
            "https://api.paystack.co/bank?country=nigeria&perPage=100",
            {
                headers: { Authorization: `Bearer ${apiKey}` },
                next: { revalidate: 86400 },
            },
        );

        if (!res.ok) {
            return { banks: FALLBACK_BANKS, source: "fallback" };
        }

        const payload = (await res.json()) as {
            status?: boolean;
            data?: PaystackBankRow[];
        };

        if (!payload.status || !Array.isArray(payload.data) || payload.data.length === 0) {
            return { banks: FALLBACK_BANKS, source: "fallback" };
        }

        // Deduplicate by bank code and infer internal account type silently
        const byCode = new Map<string, BankInstitution>();
        for (const row of payload.data) {
            if (row.active === false || !row.code || !row.name) continue;
            if (byCode.has(row.code)) continue;

            const isMobileMoney =
                MOBILE_MONEY_CODES.has(row.code) ||
                row.type === "mobile_money" ||
                /opay|palmpay|kuda|moniepoint/i.test(row.name);

            byCode.set(row.code, {
                name: row.name.trim(),
                code: row.code,
                type: isMobileMoney ? "MOBILE_MONEY" : "BANK",
                popular: POPULAR_BANK_CODES.has(row.code),
            });
        }

        const banks = Array.from(byCode.values()).sort((a, b) => {
            if (a.popular !== b.popular) return a.popular ? -1 : 1;
            return a.name.localeCompare(b.name);
        });

        if (banks.length === 0) {
            return { banks: FALLBACK_BANKS, source: "fallback" };
        }

        return { banks, source: "paystack" };
    } catch {
        return { banks: FALLBACK_BANKS, source: "fallback" };
    }
}