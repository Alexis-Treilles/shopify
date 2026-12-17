import { ThemeEvents, CartUpdatedEvent } from '@theme/events';

/**
 * Popup affiché après un ajout au panier. Il reprend la jauge « livraison offerte » rendue
 * par Shopify dans le panier latéral (donc avec le seuil du pays du client) et propose
 * d'ajouter un second article, identique ou dans une autre couleur / version.
 */
class ShippingPopup extends HTMLElement {
  connectedCallback() {
    const ref = (name) => this.querySelector(`[data-ref="shipping-popup-${name}"]`);
    this.dialog = this.querySelector('dialog');
    this.heading = this.querySelector('.shipping-popup__title');
    this.gauge = ref('gauge');
    this.form = ref('again');
    this.options = ref('options');
    this.addButton = ref('add');
    this.error = ref('error');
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
      this.heading.textContent = 'Second article ajouté !';
      return;
    }

    this.heading.textContent = 'Ajouté au panier !';
    this.#prepareSecondItem(data.items?.[0]);
    if (!this.dialog.open) this.dialog.showModal();
  }

  /** Prépare les listes couleur / version, réglées sur l'article qui vient d'être ajouté */
  async #prepareSecondItem(item) {
    this.item = item;
    this.form.hidden = true;
    this.error.hidden = true;
    if (!item?.handle) return;

    try {
      const response = await fetch(`${window.Shopify?.routes?.root || '/'}products/${item.handle}.js`);
      if (!response.ok) return;
      const product = await response.json();
      if (this.item !== item) return; // un autre article a été ajouté entre-temps

      this.product = product;
      const added = product.variants.find((variant) => variant.id === item.variant_id);
      if (!added) return;

      this.options.replaceChildren(
        ...product.options
          .filter((option) => option.values.length > 1)
          .map((option) => {
            const label = document.createElement('label');
            const name = document.createElement('span');
            const select = document.createElement('select');
            name.textContent = option.name;
            select.dataset.position = option.position;
            option.values.forEach((value) => select.add(new Option(value, value)));
            select.value = added.options[option.position - 1];
            label.append(name, select);
            return label;
          }),
      );
      this.added = added;
      this.#updateAddButton();
      this.form.hidden = false;
    } catch (error) {
      console.error(error); // le popup reste utilisable sans cette proposition
    }
  }

  #selectedVariant() {
    const wanted = [...this.added.options];
    this.options.querySelectorAll('select').forEach((select) => {
      wanted[select.dataset.position - 1] = select.value;
    });
    return this.product.variants.find((variant) => variant.options.every((value, i) => value === wanted[i]));
  }

  #updateAddButton() {
    const variant = this.#selectedVariant();
    const price = ((variant?.price || 0) / 100).toLocaleString('fr-FR', {
      style: 'currency',
      currency: Theme.currency,
      trailingZeroDisplay: 'stripIfInteger',
    });
    this.addButton.disabled = !variant?.available;
    this.addButton.firstElementChild.textContent = variant?.available ? `Ajouter un second | ${price}` : 'Indisponible';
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
      this.error.textContent = error.message || "L'ajout a échoué, veuillez réessayer.";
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
