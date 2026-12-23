import { ThemeEvents, CartUpdatedEvent } from '@theme/events';
import { isInOffer, packPrice, formatPrice, buildOptionSelects, readOptionSelects } from '@theme/rotule-pack';

/**
 * Popup affiché après un ajout au panier. Il reprend la jauge « livraison offerte » rendue
 * par Shopify dans le panier latéral (donc avec le seuil du pays du client) et propose
 * d'ajouter un autre article, identique ou dans une autre couleur / version. Quand le panier
 * contient 1 ou 2 rotules, il propose de passer au pack supérieur.
 */
class ShippingPopup extends HTMLElement {
  connectedCallback() {
    const ref = (name) => this.querySelector(`[data-ref="shipping-popup-${name}"]`);
    this.dialog = this.querySelector('dialog');
    this.heading = this.querySelector('.shipping-popup__title');
    this.gauge = ref('gauge');
    this.form = ref('again');
    this.againTitle = ref('again-title');
    this.againText = ref('again-text');
    this.options = ref('options');
    this.addButton = ref('add');
    this.error = ref('error');
    this.texts = JSON.parse(ref('texts').textContent); // textes dans la langue de la page (locales/*.json)
    this.cartUpdatedHandler = this.#onCartUpdated.bind(this);

    document.addEventListener(ThemeEvents.cartUpdated, this.cartUpdatedHandler);
    ref('cart').addEventListener('click', () => {
      this.dialog.close();
      document.querySelector('[data-ref="cart-drawer"]')?.open();
    });
    this.querySelectorAll('[data-ref="shipping-popup-close"]').forEach((button) => {
      button.addEventListener('click', () => this.dialog.close());
    });
    this.options.addEventListener('change', () => this.#updateAddButton());
    this.form.addEventListener('submit', (event) => {
      event.preventDefault();
      this.#addAnother();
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
    return ['product-form', 'quick-add', 'shipping-popup'].includes(data?.source) && Boolean(data.sections);
  }

  #onCartUpdated(event) {
    const { data } = event.detail;
    if (!this.handles(data)) return;

    const drawer = document.querySelector('[data-ref="cart-drawer"]');
    const html = data.sections[drawer?.dataset.sectionId] || '';
    const bar = new DOMParser().parseFromString(html, 'text/html').querySelector('.cart-progress-bar__container');

    this.gauge.replaceChildren(...(bar ? [document.importNode(bar, true)] : []));
    this.gauge.hidden = !bar;

    if (data.source === 'shipping-popup') {
      this.heading.textContent = this.texts.item_added;
    } else {
      this.heading.textContent = this.texts.added;
    }
    this.#prepareNextItem(data.items?.[0]);
    if (!this.dialog.open) this.dialog.showModal();
  }

  /** Prépare les listes couleur / version, réglées sur l'article qui vient d'être ajouté */
  async #prepareNextItem(item) {
    this.item = item;
    this.form.hidden = true;
    this.error.hidden = true;
    if (!item?.handle) return;

    try {
      const root = window.Shopify?.routes?.root || '/';
      const [product, cart] = await Promise.all(
        [`${root}products/${item.handle}.js`, `${root}cart.js`].map(async (url) => {
          const response = await fetch(url);
          if (!response.ok) throw new Error(`HTTP ${response.status}`);
          return response.json();
        }),
      );
      if (this.item !== item) return; // un autre article a été ajouté entre-temps

      this.added = product.variants.find((variant) => variant.id === item.variant_id);
      if (!this.added) return;

      // Rotules déjà au panier, une entrée par unité
      this.rotules = cart.items
        .filter((line) => isInOffer(line.sku))
        .flatMap((line) => Array(line.quantity).fill({ sku: line.sku, price: line.original_price }));
      this.offer = isInOffer(this.added.sku) && [1, 2].includes(this.rotules.length);
      this.variants = this.offer ? product.variants.filter((variant) => isInOffer(variant.sku)) : product.variants;

      this.form.classList.toggle('shipping-popup__again--offer', this.offer);

      buildOptionSelects(
        this.options,
        product.options.map((option) => option.name),
        this.variants,
        this.added,
      );
      this.#updateAddButton();
      this.form.hidden = false;
    } catch (error) {
      console.error(error); // le popup reste utilisable sans cette proposition
    }
  }

  /** Remplace les [mots] entre crochets d'un texte traduit */
  #fill(key, values) {
    return this.texts[key].replace(/\[(\w+)\]/g, (match, name) => values[name] ?? match);
  }

  #selectedVariant() {
    return readOptionSelects(this.options, this.variants, this.added);
  }

  #updateAddButton() {
    const variant = this.#selectedVariant();
    let text = this.texts.unavailable;
    if (this.offer && variant) {
      const size = this.rotules.length + 1;
      const pack = packPrice([...this.rotules, variant]);
      const extra = formatPrice(pack - packPrice(this.rotules));
      const delivery = size === 2 ? this.texts.free_relay : this.texts.free_home;
      const freeShipping = window.Shopify?.country === 'FR' ? delivery : '';
      this.againTitle.textContent = this.#fill('pack_title', { size, price: formatPrice(pack) });
      this.againText.textContent = this.#fill('pack_text', { extra, free: freeShipping });
      if (variant.available) text = this.#fill('add_rotule', { price: extra });
    } else {
      this.againTitle.textContent = this.texts.another;
      if (variant?.available) text = this.#fill('add_another', { price: formatPrice(variant.price) });
    }
    this.againText.hidden = !this.offer;
    this.addButton.disabled = !variant?.available;
    this.addButton.firstElementChild.textContent = text;
    this.error.hidden = true;
  }

  async #addAnother() {
    const variant = this.#selectedVariant();
    if (!variant?.available || this.adding) return;

    this.adding = true;
    this.addButton.disabled = true;
    this.error.hidden = true;
    try {
      const response = await fetch(Theme.routes.cart_add_url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          items: [{ id: variant.id, quantity: 1 }],
          sections: document.querySelector('[data-ref="cart-drawer"]')?.dataset.sectionId || '',
        }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.description || data.message);

      const count = document.querySelector('cart-icon')?.getCurrentItemCount();
      document.dispatchEvent(
        new CartUpdatedEvent(
          {},
          {
            itemCount: count == null ? undefined : count + 1,
            source: 'shipping-popup',
            sections: data.sections,
            items: data.items,
          },
        ),
      );
    } catch (error) {
      this.error.textContent = error.message || this.texts.error;
      this.error.hidden = false;
    } finally {
      this.adding = false;
      this.addButton.disabled = false;
    }
  }
}

if (!customElements.get('shipping-popup')) {
  customElements.define('shipping-popup', ShippingPopup);
}
