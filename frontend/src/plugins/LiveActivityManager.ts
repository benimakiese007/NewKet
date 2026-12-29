import { LiveActivityPlugin } from './LiveActivityPlugin';

/**
 * Helper centralisé pour gérer les Live Activities de l'application NewKet.
 * Aligne les payloads iOS (ActivityKit / Dynamic Island) et Android (RemoteViews sombre).
 */

// ---------------------------------------------------------------------------
// 🛍️ ACHETEUR (Buyer)
// ---------------------------------------------------------------------------
export const BuyerActivities = {
  /** Le client vient de valider son panier et lance le paiement */
  startPayment: async (orderId: string, shopName: string = 'NewKet') => {
    return LiveActivityPlugin.startActivity({
      orderId,
      orderNumber: `#NK-${orderId}`,
      shopName,
      status: 'PAYMENT_PENDING',
      statusTitle: 'Paiement en cours',
      statusDescription: 'Vérification de votre transaction...',
      progress: 0.1,
      currentStep: 1,
      totalSteps: 4,
    });
  },
  /** Le paiement est validé par la banque/le système */
  paymentConfirmed: async (orderId: string) => {
    return LiveActivityPlugin.updateActivity({
      orderId,
      status: 'CONFIRMED',
      statusTitle: 'Paiement confirmé',
      statusDescription: 'Votre commande est validée et payée',
      progress: 0.25,
      currentStep: 1,
      totalSteps: 4,
    });
  },
  /** Le paiement a échoué (fonds insuffisants, erreur réseau) */
  paymentFailed: async (orderId: string) => {
    await LiveActivityPlugin.updateActivity({
      orderId,
      status: 'CANCELLED',
      statusTitle: 'Paiement refusé',
      statusDescription: 'Échec de la transaction, veuillez réessayer',
      progress: 0.0,
      currentStep: 1,
      totalSteps: 4,
      isCancelled: true,
    });
    setTimeout(() => LiveActivityPlugin.endActivity({ orderId }), 10000);
  },
  /** Le vendeur a accepté et prépare la commande */
  orderPreparing: async (orderId: string) => {
    return LiveActivityPlugin.updateActivity({
      orderId,
      status: 'PREPARING',
      statusTitle: 'En préparation',
      statusDescription: 'Le vendeur prépare votre colis',
      progress: 0.5,
      currentStep: 2,
      totalSteps: 4,
    });
  },
  /** La commande est en route */
  orderShipped: async (orderId: string, deliveryTime: string = '') => {
    return LiveActivityPlugin.updateActivity({
      orderId,
      status: 'SHIPPED',
      statusTitle: 'Livraison en cours',
      statusDescription: deliveryTime
        ? `Livraison estimée : ${deliveryTime}`
        : 'Votre colis est en route',
      progress: 0.75,
      currentStep: 3,
      totalSteps: 4,
      etaText: deliveryTime || undefined,
    });
  },
  /** La commande est livrée au client */
  orderDelivered: async (orderId: string) => {
    await LiveActivityPlugin.updateActivity({
      orderId,
      status: 'DELIVERED',
      statusTitle: 'Livraison terminée',
      statusDescription: 'Bonne réception !',
      progress: 1.0,
      currentStep: 4,
      totalSteps: 4,
    });
    setTimeout(() => LiveActivityPlugin.endActivity({ orderId }), 10000);
  },
  /** Remboursement effectué */
  refundIssued: async (orderId: string) => {
    await LiveActivityPlugin.updateActivity({
      orderId,
      status: 'REFUNDED',
      statusTitle: 'Remboursement émis',
      statusDescription: 'Les fonds ont été renvoyés sur votre compte',
      progress: 1.0,
      currentStep: 4,
      totalSteps: 4,
    });
    setTimeout(() => LiveActivityPlugin.endActivity({ orderId }), 10000);
  },
};

// ---------------------------------------------------------------------------
// 🏪 VENDEUR (Seller)
// ---------------------------------------------------------------------------
export const SellerActivities = {
  /** L'acheteur a payé, le vendeur doit préparer la commande */
  paymentReceived: async (orderId: string, shopName: string = 'Espace Vendeur') => {
    return LiveActivityPlugin.startActivity({
      orderId,
      orderNumber: `VENTE #${orderId}`,
      shopName,
      status: 'CONFIRMED',
      statusTitle: 'Paiement acheteur reçu',
      statusDescription: 'Fonds sécurisés. Préparez la commande !',
      progress: 0.25,
      currentStep: 1,
      totalSteps: 4,
    });
  },
  /** Le vendeur prépare la commande */
  orderPreparing: async (orderId: string) => {
    return LiveActivityPlugin.updateActivity({
      orderId,
      status: 'PREPARING',
      statusTitle: 'En préparation',
      statusDescription: "En attente d'expédition",
      progress: 0.5,
      currentStep: 2,
      totalSteps: 4,
    });
  },
  /** Le vendeur a expédié la commande */
  orderShipped: async (orderId: string) => {
    return LiveActivityPlugin.updateActivity({
      orderId,
      status: 'SHIPPED',
      statusTitle: 'Commande expédiée',
      statusDescription: "En cours d'acheminement vers le client",
      progress: 0.75,
      currentStep: 3,
      totalSteps: 4,
    });
  },
  /** La transaction est totalement terminée, le vendeur reçoit son argent */
  fundsUnlocked: async (orderId: string) => {
    await LiveActivityPlugin.updateActivity({
      orderId,
      status: 'DELIVERED',
      statusTitle: 'Paiement débloqué',
      statusDescription: 'Fonds transférés sur votre solde vendeur',
      progress: 1.0,
      currentStep: 4,
      totalSteps: 4,
    });
    setTimeout(() => LiveActivityPlugin.endActivity({ orderId }), 10000);
  },
};

// ---------------------------------------------------------------------------
// ❌ FONCTION COMMUNE (Fin / Annulation)
// ---------------------------------------------------------------------------
export const clearLiveActivity = async (orderId?: string) => {
  return LiveActivityPlugin.endActivity(orderId ? { orderId } : undefined);
};
