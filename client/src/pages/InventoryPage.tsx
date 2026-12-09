import { useInventory } from '../api/hooks.ts';
import { BagContents } from '../components/BagContents.tsx';
import { Loading } from '../components/ui.tsx';

export function InventoryPage() {
  const inventory = useInventory();
  const total = inventory.data?.reduce((sum, e) => sum + e.quantity, 0) ?? 0;

  if (inventory.isLoading) return <Loading />;

  return (
    <>
      <section className="page-head">
        <h1>Your bag</h1>
        <p>{total ? `${total} thing${total === 1 ? '' : 's'} tucked away.` : 'Nothing in here yet.'}</p>
      </section>

      <BagContents />
    </>
  );
}
