import { ThemeEvents, QuantityBreaksUpdatedEvent } from '@theme/events';

/**
 * Offre « 2e rotule à 14 € ». Le prix réel vient de deux remises automatiques Shopify
 * (« 2e rotule à 14 € », -2 € sur la version normale, -4 € sur la simplifiée) :
 * ce fichier ne fait que l'afficher. Changer l'une oblige à changer l'autre.
 */
export const SECOND_PRICE = 1400;

/** Les « Fin de bobines », déjà à 13 €, sont exclues de l'offre */
export const isInOffer = (sku) => /^ROT-4L-(?!FIN)/.test(sku || '');

/** Prix des deux rotules : Shopify applique toujours la remise la plus forte */
export const packPrice = (first, second) => SECOND_PRICE + Math.min(first.price, second.price);

export const formatPrice = (cents) =>
  (cents / 100).toLocaleString('fr-FR', {
    style: 'currency',
    currency: Theme.currency,
    trailingZeroDisplay: 'stripIfInteger',
  });

/** Une liste déroulante par option (couleur, version), réglées sur la variante donnée */
export function buildOptionSelects(container, optionNames, variants, current) {
  container.replaceChildren(
    ...optionNames.flatMap((optionName, index) => {
      const values = [...new Set(variants.map((variant) => variant.options[index]))];
      if (values.length < 2) return [];
      const label = document.createElement('label');
      const name = document.createElement('span');
      const select = document.createElement('select');
      name.textContent = optionName;
      select.dataset.index = index;
      values.forEach((value) => select.add(new Option(value, value)));
      select.value = current.options[index];
      label.append(name, select);
      return [label];
    }),
  );
}

export function readOptionSelects(container, variants, current) {
  const wanted = [...current.options];
  container.querySelectorAll('select').forEach((select) => {
    wanted[select.dataset.index] = select.value;
  });
  return variants.find((variant) => variant.options.every((value, i) => value === wanted[i]));
}

/**
 * Choix « 1 rotule / pack de 2 » de la fiche produit. Il expose la même interface que
 * quantity-breaks.js, pour que product-form.js calcule le prix et ajoute les deux variantes.
 */
class RotulePack extends HTMLElement {
  connectedCallback() {
    const data = JSON.parse(this.querySelector('script[type="application/json"]').textContent);
    this.variants = data.variants;
    this.optionNames = data.options;
    this.offerVariants = this.variants.filter((variant) => isInOffer(variant.sku) && variant.available);
    this.second = this.querySelector('[data-ref="rotule-pack-second"]');
    this.selects = this.querySelector('[data-ref="rotule-pack-options"]');
    this.packInput = this.querySelector('input[value="2"]');
    this.secondTouched = false;

    this.variantUpdatedHandler = () => this.#refresh();
    document.addEventListener(ThemeEvents.variantUpdated, this.variantUpdatedHandler);
    this.addEventListener('change', (event) => {
      if (event.target.matches('select')) this.secondTouched = true;
      this.#refresh();
    });
    this.#refresh();
  }

  disconnectedCallback() {
    document.removeEventListener(ThemeEvents.variantUpdated, this.variantUpdatedHandler);
  }

  #first() {
    const id = this.closest('form').querySelector('input[name="id"]').value;
    return this.variants.find((variant) => String(variant.id) === String(id)) || this.variants[0];
  }

  #secondVariant() {
    return readOptionSelects(this.selects, this.offerVariants, this.secondBase);
  }

  #isPack() {
    return this.packInput.checked && Boolean(this.#secondVariant());
  }

  #refresh() {
    const first = this.#first();
    const inOffer = isInOffer(first.sku) && first.available;
    this.hidden = !inOffer;
    if (!inOffer) this.querySelector('input[value="1"]').checked = true;

    // La 2e rotule suit la première tant que le client ne l'a pas changée
    if (inOffer && !this.secondTouched) {
      this.secondBase = first;
      buildOptionSelects(this.selects, this.optionNames, this.offerVariants, first);
    }
    this.second.hidden = !this.packInput.checked;

    if (inOffer) {
      const second = this.#secondVariant() || first;
      this.querySelector('[data-ref="rotule-pack-single-price"]').textContent = formatPrice(first.price);
      this.querySelector('[data-ref="rotule-pack-price"]').textContent = formatPrice(packPrice(first, second));
      this.querySelector('[data-ref="rotule-pack-compare"]').textContent = formatPrice(first.price + second.price);
    }
    this.dispatchEvent(new QuantityBreaksUpdatedEvent());
  }

  // Interface attendue par product-form.js
  isVariantSelectorActivated() {
    return true;
  }

  getSelectedQuantity() {
    return { dataset: { quantity: this.#isPack() ? 2 : 1 } };
  }

  getSelectedItems() {
    const items = [{ id: this.#first().id, quantity: 1 }];
    if (this.#isPack()) items.push({ id: this.#secondVariant().id, quantity: 1 });
    return items;
  }

  getPrices() {
    const first = this.#first();
    if (!this.#isPack()) return { price: first.price, compareAtPrice: first.price };
    const second = this.#secondVariant();
    return { price: packPrice(first, second), compareAtPrice: first.price + second.price };
  }

  getDiscount() {
    return { type: 'value', value: 0, percentage: 0 };
  }
}

if (!customElements.get('rotule-pack')) {
  customElements.define('rotule-pack', RotulePack);
}
