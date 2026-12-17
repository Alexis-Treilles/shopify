import { ThemeEvents } from '@theme/events';

/**
 * Popup affiché après un ajout au panier : il reprend la jauge « livraison offerte »
 * rendue par Shopify dans le panier latéral, donc avec les seuils du pays du client.
 */
class ShippingPopup extends HTMLElement {
  connectedCallback() {
    this.dialog = this.querySelector('dialog');
    this.gauge = this.querySelector('[data-ref="shipping-popup-gauge"]');
    this.cartUpdatedHandler = this.#onCartUpdated.bind(this);

    document.addEventListener(ThemeEvents.cartUpdated, this.cartUpdatedHandler);
    this.querySelector('[data-ref="shipping-popup-cart"]').addEventListener('click', () => {
      this.dialog.close();
      document.querySelector('[data-ref="cart-drawer"]')?.open();
    });
    this.querySelectorAll('[data-ref="shipping-popup-close"]').forEach((button) => {
      button.addEventListener('click', () => this.dialog.close());
    });
    // Un clic sur le fond ferme le popup
    this.dialog.addEventListener('click', (event) => {
      if (event.target === this.dialog) this.dialog.close();
    });
  }

  disconnectedCallback() {
    document.removeEventListener(ThemeEvents.cartUpdated, this.cartUpdatedHandler);
  }

  /** Vrai si cette mise à jour du panier doit ouvrir le popup plutôt que le panier latéral */
  handles(data) {
    return ['product-form', 'quick-add'].includes(data?.source) && Boolean(data.sections);
  }

  #onCartUpdated(event) {
    const { data } = event.detail;
    if (!this.handles(data)) return;

    const drawer = document.querySelector('[data-ref="cart-drawer"]');
    const html = data.sections[drawer?.dataset.sectionId] || '';
    const bar = new DOMParser().parseFromString(html, 'text/html').querySelector('.cart-progress-bar__container');

    this.gauge.replaceChildren(...(bar ? [document.importNode(bar, true)] : []));
    this.gauge.hidden = !bar;

    if (!this.dialog.open) this.dialog.showModal();
  }
}

if (!customElements.get('shipping-popup')) {
  customElements.define('shipping-popup', ShippingPopup);
}
