//! The shop rules. `can_buy` says why not: owned already, not for sale, in
//! debt, or not enough money. In debt the shop is closed. A purchase never
//! takes the bank under $0. A purchase takes the price and grants the item in
//! one step, so a second press finds it owned and charges nothing. No
//! refunds, no real money, no timers, no random boxes.

use crate::catalog::{Item, Kind, item_of};
use crate::store::Progress;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Reason {
    Owned,
    NotForSale,
    Debt,
    Money,
}

impl Reason {
    /// The words the garage shows.
    pub fn words(self) -> &'static str {
        match self {
            Reason::Owned => "Owned",
            Reason::NotForSale => "Not for sale",
            Reason::Debt => "Pay off the race debt first",
            Reason::Money => "Not enough money yet",
        }
    }
}

/// Why `item` cannot be bought with `balance` (cents): none when it can.
/// The second number is the cents still needed.
pub fn can_buy(item: Option<&Item>, balance: i64, p: &Progress) -> Result<(), (Reason, i64)> {
    let Some(item) = item else { return Err((Reason::NotForSale, 0)) };
    if p.owns(item.kind, item.id) {
        return Err((Reason::Owned, 0));
    }
    if item.price <= 0 {
        return Err((Reason::NotForSale, 0));
    }
    if balance < 0 {
        return Err((Reason::Debt, item.price - balance));
    }
    if balance < item.price {
        return Err((Reason::Money, item.price - balance));
    }
    Ok(())
}

/// The shop is closed (in debt).
pub fn shop_closed(balance: i64) -> bool {
    balance < 0
}

/// The cheapest item not owned yet: what a new player sees as "next".
pub fn next_purchase<'a>(items: impl Iterator<Item = &'a Item>, p: &Progress) -> Option<&'a Item> {
    items.filter(|it| it.price > 0 && !p.owns(it.kind, it.id)).min_by_key(|it| it.price)
}

/// Buy `kind`/`id`: the bank pays the price and the item is owned. A horn
/// bought is chosen too.
pub fn buy(p: &mut Progress, kind: Kind, id: &str) -> Result<&'static Item, (Reason, i64)> {
    let item = item_of(kind, id);
    can_buy(item, p.bank_cents, p)?;
    let item = item.expect("can_buy checked it");
    p.bank_cents -= item.price;
    p.grant(kind, id, "shop");
    if kind == Kind::Horn {
        p.choose_horn(id);
    }
    Ok(item)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::catalog::{HORNS, for_sale};

    fn with(cents: i64) -> Progress {
        Progress { bank_cents: cents, ..Default::default() }
    }

    #[test]
    fn can_buy_owned_not_for_sale_debt_not_enough_money_yes() {
        let p = with(0);
        let fog = item_of(Kind::Horn, "foghorn");
        assert_eq!(can_buy(item_of(Kind::Horn, "stock"), 99_999, &p), Err((Reason::Owned, 0)));
        assert_eq!(can_buy(None, 99_999, &p), Err((Reason::NotForSale, 0)));
        assert_eq!(can_buy(fog, -100_000, &p).unwrap_err().0, Reason::Debt);
        assert_eq!(can_buy(fog, 4_000, &p), Err((Reason::Money, 6_000)));
        assert_eq!(can_buy(fog, 10_000, &p), Ok(()));
    }

    #[test]
    fn in_debt_the_shop_is_closed_for_everything() {
        let p = with(-1);
        for it in for_sale() {
            assert_eq!(can_buy(Some(it), -1, &p).unwrap_err().0, Reason::Debt, "{}", it.id);
        }
        assert!(shop_closed(-1));
        assert!(!shop_closed(0));
    }

    #[test]
    fn a_new_player_with_0_sees_the_next_purchase_and_its_price() {
        let p = with(0);
        let next = next_purchase(for_sale(), &p).unwrap();
        assert_eq!((next.id, next.price), ("foghorn", 10_000));
        assert_eq!(next_purchase(crate::catalog::UPGRADES.iter(), &p).unwrap().id, "street-tires");
        let mut rich = with(0);
        for h in &HORNS {
            rich.grant(Kind::Horn, h.id, "x");
        }
        assert_eq!(next_purchase(HORNS.iter(), &rich), None);
    }

    #[test]
    fn a_purchase_one_charge_then_the_grant_never_under_0() {
        let mut p = with(60_000);
        let it = buy(&mut p, Kind::Upgrade, "street-tires").unwrap();
        assert_eq!(it.price, 60_000);
        assert_eq!(p.bank_cents, 0);
        assert!(p.owns(Kind::Upgrade, "street-tires"));
        assert_eq!(p.grants["upgrade:street-tires"], "shop");
        assert_eq!(buy(&mut p, Kind::Horn, "foghorn").unwrap_err().0, Reason::Money);
        assert_eq!(p.bank_cents, 0);
        let mut h = with(20_000);
        buy(&mut h, Kind::Horn, "foghorn").unwrap();
        assert_eq!(h.horn, "foghorn", "a horn bought is chosen");
    }

    #[test]
    fn a_double_click_charges_once() {
        let mut p = with(50_000);
        assert!(buy(&mut p, Kind::Horn, "foghorn").is_ok());
        assert_eq!(buy(&mut p, Kind::Horn, "foghorn").unwrap_err().0, Reason::Owned);
        assert_eq!(p.bank_cents, 40_000);
    }
}
