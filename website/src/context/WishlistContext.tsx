import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { onSavedItemsChanged, readSavedItems } from "./savedItems";

export type WishlistProduct = {
  id: number;
  name: string;
  category: string;
  price: number;
  oldPrice?: number;
  image: string;
};

type WishlistContextType = {
  wishlistItems: WishlistProduct[];
  wishlistCount: number;
  isInWishlist: (productId: number) => boolean;
  addToWishlist: (product: WishlistProduct) => void;
  removeFromWishlist: (productId: number) => void;
  toggleWishlist: (product: WishlistProduct) => void;
};

const WishlistContext = createContext<WishlistContextType | undefined>(
  undefined
);

const STORAGE_KEY = "furniture_wishlist";

const readSavedWishlist = (): WishlistProduct[] | null => readSavedItems(STORAGE_KEY);

const saveWishlist = (items: WishlistProduct[]) => {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(items));
  } catch {
    // Keep the current wishlist in memory if browser storage is unavailable.
  }
};

export const WishlistProvider = ({ children }: { children: ReactNode }) => {
  const [wishlistItems, setWishlistItems] = useState<WishlistProduct[]>(() => readSavedWishlist() ?? []);

  // Another tab may have changed the wishlist: take over its version instead of overwriting it.
  useEffect(
    () =>
      onSavedItemsChanged(STORAGE_KEY, () => {
        const saved = readSavedWishlist();
        if (saved) setWishlistItems(saved);
      }),
    []
  );

  useEffect(() => {
    saveWishlist(wishlistItems);
  }, [wishlistItems]);

  const wishlistCount = wishlistItems.length;

  const isInWishlist = (productId: number) => {
    return wishlistItems.some((item) => item.id === productId);
  };

  const addToWishlist = (product: WishlistProduct) => {
    setWishlistItems((items) =>
      items.some((item) => item.id === product.id) ? items : [...items, product]
    );
  };

  const removeFromWishlist = (productId: number) => {
    setWishlistItems((items) => items.filter((item) => item.id !== productId));
  };

  const toggleWishlist = (product: WishlistProduct) => {
    setWishlistItems((items) =>
      items.some((item) => item.id === product.id)
        ? items.filter((item) => item.id !== product.id)
        : [...items, product]
    );
  };

  const value = useMemo(
    () => ({
      wishlistItems,
      wishlistCount,
      isInWishlist,
      addToWishlist,
      removeFromWishlist,
      toggleWishlist,
    }),
    [wishlistItems, wishlistCount]
  );

  return (
    <WishlistContext.Provider value={value}>
      {children}
    </WishlistContext.Provider>
  );
};

export const useWishlist = () => {
  const context = useContext(WishlistContext);

  if (!context) {
    throw new Error("useWishlist must be used inside WishlistProvider");
  }

  return context;
};
