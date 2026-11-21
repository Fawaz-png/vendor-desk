export type NigerianBank = {
    name: string;
    code: string; // Official CBN / Paystack bank code
    type: "BANK" | "MOBILE_MONEY";
    popular?: boolean;
};

export const NIGERIAN_BANKS: NigerianBank[] = [
    // Popular Commercial Banks & Fintechs first
    { name: "GTBank (Guaranty Trust Bank)", code: "058", type: "BANK", popular: true },
    { name: "OPay", code: "999992", type: "MOBILE_MONEY", popular: true },
    { name: "Moniepoint MFB", code: "50515", type: "MOBILE_MONEY", popular: true },
    { name: "Kuda Bank", code: "50211", type: "MOBILE_MONEY", popular: true },
    { name: "PalmPay", code: "999991", type: "MOBILE_MONEY", popular: true },
    { name: "Access Bank", code: "044", type: "BANK", popular: true },
    { name: "Zenith Bank", code: "057", type: "BANK", popular: true },
    { name: "UBA (United Bank for Africa)", code: "033", type: "BANK", popular: true },
    { name: "First Bank of Nigeria", code: "011", type: "BANK", popular: true },
    { name: "Wema Bank / ALAT", code: "035", type: "BANK", popular: true },

    // Other Commercial Banks & Fintechs
    { name: "Fidelity Bank", code: "070", type: "BANK" },
    { name: "FCMB (First City Monument Bank)", code: "214", type: "BANK" },
    { name: "Stanbic IBTC Bank", code: "221", type: "BANK" },
    { name: "Sterling Bank", code: "232", type: "BANK" },
    { name: "Polaris Bank", code: "076", type: "BANK" },
    { name: "Union Bank", code: "032", type: "BANK" },
    { name: "Ecobank Nigeria", code: "050", type: "BANK" },
    { name: "Keystone Bank", code: "082", type: "BANK" },
    { name: "Providus Bank", code: "101", type: "BANK" },
    { name: "Jaiz Bank", code: "301", type: "BANK" },
    { name: "Lotus Bank", code: "303", type: "BANK" },
    { name: "TAJBank", code: "302", type: "BANK" },
    { name: "Globus Bank", code: "00103", type: "BANK" },
    { name: "Parallex Bank", code: "104", type: "BANK" },
    { name: "SunTrust Bank", code: "100", type: "BANK" },
    { name: "Titan Trust Bank", code: "102", type: "BANK" },
    { name: "Carbon", code: "565", type: "MOBILE_MONEY" },
    { name: "FairMoney MFB", code: "51318", type: "MOBILE_MONEY" },
    { name: "VFD Microfinance Bank", code: "566", type: "MOBILE_MONEY" },
    { name: "Rubies MFB", code: "125", type: "MOBILE_MONEY" },
    { name: "Sparkle Microfinance Bank", code: "51310", type: "MOBILE_MONEY" },
];