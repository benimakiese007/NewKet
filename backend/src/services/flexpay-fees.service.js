/**
 * Service de calcul des frais FlexPay et des commissions
 */

export const getOperatorFees = async (client, currency, payoutOperator) => {
    try {
        const { data } = await client
            .from('kpay_operator_fees')
            .select('payout_rate, payin_rate')
            .eq('currency', currency)
            .eq('operator', payoutOperator)
            .eq('is_active', true)
            .single();
        
        if (data) {
            return {
                payout_rate: parseFloat(data.payout_rate) / 100,
                payin_rate: parseFloat(data.payin_rate) / 100
            };
        }
    } catch (e) {
        console.error('Error fetching operator fees:', e.message);
    }
    
    // Fallback if not found
    return {
        payout_rate: 0.02,
        payin_rate: 0.025
    };
};

export const getMaxPayinRate = async (client, currency) => {
    try {
        const { data } = await client
            .from('kpay_operator_fees')
            .select('payin_rate')
            .eq('currency', currency)
            .eq('is_active', true)
            .order('payin_rate', { ascending: false })
            .limit(1)
            .single();
            
        if (data) {
            return {
                rate: parseFloat(data.payin_rate) / 100
            };
        }
    } catch (e) {
        console.error('Error fetching max payin rate:', e.message);
    }
    
    // Fallback if not found
    return { 
        rate: 0.025
    };
};

export const DEFAULT_NEWKET_COMMISSION_RATE = 0.02;

export const getNewKetCommissionRate = async (client) => {
    try {
        const { data } = await client
            .from('settings')
            .select('platform_commission_rate')
            .eq('id', 'global-settings')
            .maybeSingle();

        const raw = Number(data?.platform_commission_rate);
        if (Number.isFinite(raw) && raw > 0) {
            return raw / 100;
        }
    } catch (e) {
        console.error('Error fetching NewKet commission rate:', e.message);
    }

    return DEFAULT_NEWKET_COMMISSION_RATE;
};

/**
 * Formule unique alignée sur le Simulateur V3 :
 * 1. Base nette = (Articles + Livraison - Marchandage - Promo)
 * 2. Commission NewKet = Base nette × commissionRate (défaut 2 %)
 * 3. Montant cible avant FlexPay In = Base nette + Commission NewKet
 * 4. Total payé par le client = Montant cible / (1 - payinRate)
 * 5. Frais protection acheteur (FlexPay In) = Total client - Montant cible
 */
export const computeClientCheckoutTotals = (
    baseBeforeFees,
    commissionRate = DEFAULT_NEWKET_COMMISSION_RATE,
    payinRate = 0.025
) => {
    const safeBase = Math.max(0, Number(baseBeforeFees || 0));
    const safeCommRate = (Number.isFinite(Number(commissionRate)) && Number(commissionRate) >= 0)
        ? Number(commissionRate)
        : DEFAULT_NEWKET_COMMISSION_RATE;
    const safePayinRate = (Number.isFinite(Number(payinRate)) && Number(payinRate) >= 0 && Number(payinRate) < 1)
        ? Number(payinRate)
        : 0;

    const commissionAmount = Math.round(safeBase * safeCommRate * 100) / 100;
    const basePlusCommission = safeBase + commissionAmount;
    const rawClientTotal = safePayinRate > 0
        ? (basePlusCommission / (1 - safePayinRate))
        : basePlusCommission;
    const clientTotal = Math.round(rawClientTotal * 100) / 100;
    const payinFeeAmount = Math.round((clientTotal - basePlusCommission) * 100) / 100;
    const serviceFeeTotal = Math.round((clientTotal - safeBase) * 100) / 100;

    return {
        baseBeforeFees: Math.round(safeBase * 100) / 100,
        commissionRate: safeCommRate,
        commissionAmount,
        payinRate: safePayinRate,
        payinFeeAmount,
        serviceFeeTotal,
        clientTotal
    };
};

export const computeVendorPayout = (totalAmount, commissionRate, payoutFeeRate) => {
    // Arrondir à 2 décimales
    const commissionAmount = Math.round(totalAmount * commissionRate * 100) / 100;
    const payoutFeeAmount = Math.round(totalAmount * payoutFeeRate * 100) / 100;
    const vendorPayout = Math.round((totalAmount - commissionAmount - payoutFeeAmount) * 100) / 100;
    
    return {
        commissionAmount,
        payoutFeeAmount,
        vendorPayout
    };
};
