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

export const DEFAULT_REFUND_NK_POLICY = 'ZERO'; // 'ZERO' (0% NewKet sur remboursé) | 'KEEP' (NewKet garde 2% partout)

/**
 * Calcul V4 des remboursements (Total & Partiel) :
 * - baseAmount : Total avant frais (marchandise + livraison - marchandage - promo)
 * - faultParty : 'VENDOR' (client protégé) | 'BUYER' (client paie FlexPay Out)
 * - nkPolicy : 'ZERO' (0% NewKet sur part remboursée) | 'KEEP' (NewKet garde sa comm partout)
 */
export const computeDisputeRefundBreakdown = ({
    baseAmount,
    commissionRate = DEFAULT_NEWKET_COMMISSION_RATE,
    payoutRate = 0.02,
    resolution = 'FULL_REFUND',
    requestedRefundAmount = 0,
    faultParty = 'VENDOR',
    nkPolicy = DEFAULT_REFUND_NK_POLICY
}) => {
    const safeBase = Math.max(0, Number(baseAmount || 0));
    const safeCommRate = (Number.isFinite(Number(commissionRate)) && Number(commissionRate) >= 0)
        ? Number(commissionRate)
        : DEFAULT_NEWKET_COMMISSION_RATE;
    const safePayoutRate = (Number.isFinite(Number(payoutRate)) && Number(payoutRate) >= 0 && Number(payoutRate) < 1)
        ? Number(payoutRate)
        : 0.02;
    const normalizedFault = String(faultParty || 'VENDOR').toUpperCase() === 'BUYER' ? 'BUYER' : 'VENDOR';
    const normalizedPolicy = String(nkPolicy || DEFAULT_REFUND_NK_POLICY).toUpperCase() === 'KEEP' ? 'KEEP' : 'ZERO';

    const nkCheckout = Math.round(safeBase * safeCommRate * 100) / 100;
    const escrowAvailable = Math.round((safeBase + nkCheckout) * 100) / 100;

    if (resolution === 'FULL_REFUND') {
        const payoutClient = Math.round(safeBase * safePayoutRate * 100) / 100;
        let clientRefund = safeBase;
        let newketCommission = 0;

        if (normalizedFault === 'VENDOR') {
            if (normalizedPolicy === 'ZERO') {
                clientRefund = safeBase;
                newketCommission = Math.round((nkCheckout - payoutClient) * 100) / 100;
            } else {
                clientRefund = Math.max(0, Math.round((safeBase - payoutClient) * 100) / 100);
                newketCommission = nkCheckout;
            }
        } else {
            if (normalizedPolicy === 'ZERO') {
                clientRefund = Math.max(0, Math.round((escrowAvailable - payoutClient) * 100) / 100);
                newketCommission = 0;
            } else {
                clientRefund = Math.max(0, Math.round((safeBase - payoutClient) * 100) / 100);
                newketCommission = nkCheckout;
            }
        }

        return {
            baseAmount: Math.round(safeBase * 100) / 100,
            escrowAvailable,
            clientShare: Math.round(safeBase * 100) / 100,
            vendorShare: 0,
            clientRefund,
            vendorPayout: 0,
            payoutClient,
            payoutVendor: 0,
            newketCommission,
            faultParty: normalizedFault,
            nkPolicy: normalizedPolicy
        };
    }

    // PARTIAL_REFUND
    const clientShare = Math.min(safeBase, Math.max(0, Math.round(Number(requestedRefundAmount || 0) * 100) / 100));
    const vendorShare = Math.max(0, Math.round((safeBase - clientShare) * 100) / 100);
    const payoutClient = Math.round(clientShare * safePayoutRate * 100) / 100;
    const payoutVendor = Math.round(vendorShare * safePayoutRate * 100) / 100;
    const vendorBasePayout = Math.max(0, Math.round((vendorShare - payoutVendor) * 100) / 100);

    let clientRefund = clientShare;
    let vendorPayout = vendorBasePayout;

    if (normalizedFault === 'VENDOR') {
        clientRefund = clientShare;
        vendorPayout = normalizedPolicy === 'KEEP'
            ? Math.max(0, Math.round((vendorBasePayout - payoutClient) * 100) / 100)
            : vendorBasePayout;
    } else {
        clientRefund = Math.max(0, Math.round((clientShare - payoutClient) * 100) / 100);
        if (normalizedPolicy === 'ZERO') {
            const nkOnRefunded = Math.round(clientShare * safeCommRate * 100) / 100;
            vendorPayout = Math.round((vendorBasePayout + nkOnRefunded) * 100) / 100;
        } else {
            vendorPayout = vendorBasePayout;
        }
    }

    const newketCommission = Math.round((escrowAvailable - clientRefund - vendorPayout - payoutClient - payoutVendor) * 100) / 100;

    return {
        baseAmount: Math.round(safeBase * 100) / 100,
        escrowAvailable,
        clientShare,
        vendorShare,
        clientRefund,
        vendorPayout,
        payoutClient,
        payoutVendor,
        newketCommission,
        faultParty: normalizedFault,
        nkPolicy: normalizedPolicy
    };
};
