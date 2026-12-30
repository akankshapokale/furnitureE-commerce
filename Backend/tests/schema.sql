CREATE SEQUENCE public.addresses_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;
CREATE TABLE public.addresses (
    id integer DEFAULT nextval('public.addresses_id_seq'::regclass) NOT NULL,
    user_id integer NOT NULL,
    address_line1 character varying(255) NOT NULL,
    address_line2 character varying(255),
    city character varying(100) NOT NULL,
    state character varying(100) NOT NULL,
    postal_code character varying(20) NOT NULL,
    country character varying(100) DEFAULT 'India'::character varying,
    address_type character varying(30) DEFAULT 'home'::character varying,
    is_default boolean DEFAULT false,
    created_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP,
    updated_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP
);
CREATE SEQUENCE public.categories_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;
CREATE TABLE public.categories (
    id integer DEFAULT nextval('public.categories_id_seq'::regclass) NOT NULL,
    name character varying(100) NOT NULL,
    description text,
    image_url text,
    is_active boolean DEFAULT true,
    created_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP,
    updated_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP
);
CREATE SEQUENCE public.custom_size_request_history_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;
CREATE TABLE public.custom_size_request_history (
    id bigint DEFAULT nextval('public.custom_size_request_history_id_seq'::regclass) NOT NULL,
    request_id bigint NOT NULL,
    from_status text,
    to_status text NOT NULL,
    action_by_type text NOT NULL,
    action_by_id integer,
    action_by_name text,
    remarks text,
    metadata jsonb,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT custom_size_request_history_action_by_type_check CHECK ((action_by_type = ANY (ARRAY['customer'::text, 'admin'::text, 'system'::text])))
);
CREATE SEQUENCE public.custom_size_requests_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;
CREATE TABLE public.custom_size_requests (
    id bigint DEFAULT nextval('public.custom_size_requests_id_seq'::regclass) NOT NULL,
    request_id text NOT NULL,
    customer_id integer,
    customer_name text NOT NULL,
    customer_email text NOT NULL,
    customer_phone text,
    product_id integer,
    product_name text NOT NULL,
    product_image text,
    length_cm numeric(10,2) NOT NULL,
    width_cm numeric(10,2) NOT NULL,
    height_cm numeric(10,2) NOT NULL,
    measurement_unit text DEFAULT 'CM'::text NOT NULL,
    status text DEFAULT 'Pending'::text NOT NULL,
    admin_remarks text,
    quotation_amount numeric(12,2),
    quotation_details text,
    customer_decision text,
    customer_decided_at timestamp with time zone,
    quotation_sent_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    order_id integer,
    additional_charges numeric(12,2) DEFAULT 0,
    terms_and_conditions text,
    validity_date date,
    reference_image text,
    customer_rejection_reason text,
    additional_requirements text,
    CONSTRAINT custom_size_requests_additional_charges_check CHECK (((additional_charges IS NULL) OR (additional_charges >= (0)::numeric))),
    CONSTRAINT custom_size_requests_customer_decision_check CHECK (((customer_decision IS NULL) OR (customer_decision = ANY (ARRAY['Accepted'::text, 'Rejected'::text])))),
    CONSTRAINT custom_size_requests_height_cm_check CHECK ((height_cm > (0)::numeric)),
    CONSTRAINT custom_size_requests_length_cm_check CHECK ((length_cm > (0)::numeric)),
    CONSTRAINT custom_size_requests_measurement_unit_check CHECK ((measurement_unit = 'CM'::text)),
    CONSTRAINT custom_size_requests_quotation_amount_check CHECK (((quotation_amount IS NULL) OR (quotation_amount >= (0)::numeric))),
    CONSTRAINT custom_size_requests_status_check CHECK ((status = ANY (ARRAY['Pending'::text, 'Under Review'::text, 'Quotation Sent'::text, 'Approved'::text, 'Rejected'::text]))),
    CONSTRAINT custom_size_requests_width_cm_check CHECK ((width_cm > (0)::numeric))
);
CREATE SEQUENCE public.hero_banners_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;
CREATE TABLE public.hero_banners (
    id integer DEFAULT nextval('public.hero_banners_id_seq'::regclass) NOT NULL,
    eyebrow character varying(100) DEFAULT 'MODERN FURNITURE'::character varying,
    title character varying(255) NOT NULL,
    description text,
    image_url text NOT NULL,
    button_text character varying(100) DEFAULT 'Shop Now'::character varying,
    button_link text DEFAULT '/shop'::text,
    is_active boolean DEFAULT true,
    created_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP,
    display_order integer DEFAULT 0 NOT NULL
);
CREATE SEQUENCE public.offers_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;
CREATE TABLE public.offers (
    id integer DEFAULT nextval('public.offers_id_seq'::regclass) NOT NULL,
    product_id integer NOT NULL,
    title character varying(150) NOT NULL,
    description text,
    discount_type character varying(20) NOT NULL,
    discount_value numeric(12,2) NOT NULL,
    start_date timestamp without time zone,
    end_date timestamp without time zone,
    is_active boolean DEFAULT true,
    created_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP,
    updated_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP
);
CREATE SEQUENCE public.order_items_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;
CREATE TABLE public.order_items (
    id integer DEFAULT nextval('public.order_items_id_seq'::regclass) NOT NULL,
    order_id integer NOT NULL,
    product_id integer NOT NULL,
    variant_id integer,
    product_name character varying(200) NOT NULL,
    sku character varying(100),
    quantity integer DEFAULT 1 NOT NULL,
    unit_price numeric(12,2) NOT NULL,
    discount_amount numeric(12,2) DEFAULT 0,
    total_price numeric(12,2) NOT NULL,
    created_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP,
    inventory_deducted boolean DEFAULT false NOT NULL
);
CREATE SEQUENCE public.orders_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;
CREATE TABLE public.orders (
    id integer DEFAULT nextval('public.orders_id_seq'::regclass) NOT NULL,
    order_number character varying(50) NOT NULL,
    user_id integer NOT NULL,
    shipping_address_id integer,
    subtotal numeric(12,2) DEFAULT 0 NOT NULL,
    discount_amount numeric(12,2) DEFAULT 0 NOT NULL,
    shipping_charge numeric(12,2) DEFAULT 0 NOT NULL,
    tax_amount numeric(12,2) DEFAULT 0 NOT NULL,
    total_amount numeric(12,2) DEFAULT 0 NOT NULL,
    status character varying(30) DEFAULT 'pending'::character varying NOT NULL,
    payment_status character varying(30) DEFAULT 'pending'::character varying NOT NULL,
    notes text,
    created_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP,
    updated_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP
);
CREATE SEQUENCE public.payments_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;
CREATE TABLE public.payments (
    id integer DEFAULT nextval('public.payments_id_seq'::regclass) NOT NULL,
    order_id integer NOT NULL,
    transaction_id character varying(150),
    payment_method character varying(50) NOT NULL,
    payment_status character varying(30) DEFAULT 'pending'::character varying NOT NULL,
    amount numeric(12,2) NOT NULL,
    payment_date timestamp without time zone,
    failure_reason text,
    created_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP,
    updated_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP
);
CREATE SEQUENCE public.product_images_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;
CREATE TABLE public.product_images (
    id integer DEFAULT nextval('public.product_images_id_seq'::regclass) NOT NULL,
    product_id integer NOT NULL,
    image_url text NOT NULL,
    alt_text character varying(255),
    display_order integer DEFAULT 0,
    is_primary boolean DEFAULT false,
    created_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP
);
CREATE SEQUENCE public.product_reviews_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;
CREATE TABLE public.product_reviews (
    id integer DEFAULT nextval('public.product_reviews_id_seq'::regclass) NOT NULL,
    product_id integer NOT NULL,
    user_id integer,
    reviewer_name character varying(120) NOT NULL,
    rating smallint NOT NULL,
    title character varying(160),
    comment text,
    is_verified_purchase boolean DEFAULT false NOT NULL,
    status character varying(20) DEFAULT 'pending'::character varying NOT NULL,
    created_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    updated_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    image_url text,
    image_urls jsonb DEFAULT '[]'::jsonb NOT NULL,
    CONSTRAINT product_reviews_rating_check CHECK (((rating >= 1) AND (rating <= 5))),
    CONSTRAINT product_reviews_status_check CHECK (((status)::text = ANY (ARRAY[('pending'::character varying)::text, ('approved'::character varying)::text, ('hidden'::character varying)::text])))
);
CREATE SEQUENCE public.product_variants_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;
CREATE TABLE public.product_variants (
    id integer DEFAULT nextval('public.product_variants_id_seq'::regclass) NOT NULL,
    product_id integer NOT NULL,
    variant_name character varying(150) NOT NULL,
    sku character varying(100),
    price numeric(12,2),
    stock_quantity integer DEFAULT 0 NOT NULL,
    attributes jsonb,
    is_active boolean DEFAULT true,
    created_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP,
    updated_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP
);
CREATE SEQUENCE public.products_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;
CREATE TABLE public.products (
    id integer DEFAULT nextval('public.products_id_seq'::regclass) NOT NULL,
    category_id integer NOT NULL,
    sub_category_id integer,
    name character varying(200) NOT NULL,
    slug character varying(220) NOT NULL,
    description text,
    price numeric(12,2) DEFAULT 0 NOT NULL,
    discount_price numeric(12,2),
    sku character varying(100),
    stock_quantity integer DEFAULT 0 NOT NULL,
    status character varying(30) DEFAULT 'active'::character varying,
    is_featured boolean DEFAULT false,
    created_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP,
    updated_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP,
    short_description text,
    specifications jsonb DEFAULT '[]'::jsonb NOT NULL,
    highlights jsonb DEFAULT '[]'::jsonb NOT NULL,
    info_sections jsonb DEFAULT '[]'::jsonb NOT NULL,
    related_product_ids integer[] DEFAULT '{}'::integer[] NOT NULL,
    badge text,
    catalog_rating numeric(2,1),
    catalog_rating_count integer DEFAULT 0 NOT NULL
);
CREATE SEQUENCE public.returns_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;
CREATE TABLE public.returns (
    id integer DEFAULT nextval('public.returns_id_seq'::regclass) NOT NULL,
    order_id integer NOT NULL,
    order_item_id integer,
    return_reason text NOT NULL,
    return_status character varying(30) DEFAULT 'requested'::character varying NOT NULL,
    refund_amount numeric(12,2) DEFAULT 0,
    requested_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP,
    approved_at timestamp without time zone,
    completed_at timestamp without time zone,
    notes text,
    created_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP,
    updated_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP
);
CREATE SEQUENCE public.shipments_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;
CREATE TABLE public.shipments (
    id integer DEFAULT nextval('public.shipments_id_seq'::regclass) NOT NULL,
    order_id integer NOT NULL,
    tracking_number character varying(150),
    courier_name character varying(100),
    shipment_status character varying(30) DEFAULT 'pending'::character varying NOT NULL,
    shipped_at timestamp without time zone,
    estimated_delivery timestamp without time zone,
    delivered_at timestamp without time zone,
    shipping_address_id integer,
    created_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP,
    updated_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP
);
CREATE SEQUENCE public.sub_categories_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;
CREATE TABLE public.sub_categories (
    id integer DEFAULT nextval('public.sub_categories_id_seq'::regclass) NOT NULL,
    category_id integer NOT NULL,
    name character varying(100) NOT NULL,
    description text,
    image_url text,
    is_active boolean DEFAULT true,
    created_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP,
    updated_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP,
    group_name text
);
CREATE SEQUENCE public.users_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;
CREATE TABLE public.users (
    id integer DEFAULT nextval('public.users_id_seq'::regclass) NOT NULL,
    name character varying(100) NOT NULL,
    email character varying(150) NOT NULL,
    password_hash text,
    phone character varying(20),
    role character varying(30) DEFAULT 'customer'::character varying,
    is_active boolean DEFAULT true,
    created_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP,
    updated_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP,
    google_id text,
    avatar_url text,
    auth_provider text DEFAULT 'local'::text NOT NULL,
    pincode character varying(10),
    flat text,
    area text,
    landmark text,
    city character varying(100),
    state character varying(100),
    designation text,
    permissions text[] DEFAULT '{}'::text[] NOT NULL,
    department text
);
CREATE SEQUENCE public.website_content_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;
CREATE TABLE public.website_content (
    id integer DEFAULT nextval('public.website_content_id_seq'::regclass) NOT NULL,
    content_key character varying(100) NOT NULL,
    content jsonb DEFAULT '{}'::jsonb NOT NULL,
    is_published boolean DEFAULT false NOT NULL,
    updated_at timestamp with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    updated_by integer,
    CONSTRAINT website_content_key_format CHECK (((content_key)::text ~ '^[a-z0-9][a-z0-9_-]{0,99}$'::text)),
    CONSTRAINT website_content_object CHECK ((jsonb_typeof(content) = 'object'::text))
);
ALTER TABLE ONLY public.addresses
    ADD CONSTRAINT addresses_pkey PRIMARY KEY (id);
ALTER TABLE ONLY public.categories
    ADD CONSTRAINT categories_name_key UNIQUE (name);
ALTER TABLE ONLY public.categories
    ADD CONSTRAINT categories_pkey PRIMARY KEY (id);
ALTER TABLE ONLY public.custom_size_request_history
    ADD CONSTRAINT custom_size_request_history_pkey PRIMARY KEY (id);
ALTER TABLE ONLY public.custom_size_requests
    ADD CONSTRAINT custom_size_requests_order_id_key UNIQUE (order_id);
ALTER TABLE ONLY public.custom_size_requests
    ADD CONSTRAINT custom_size_requests_pkey PRIMARY KEY (id);
ALTER TABLE ONLY public.custom_size_requests
    ADD CONSTRAINT custom_size_requests_request_id_key UNIQUE (request_id);
ALTER TABLE ONLY public.hero_banners
    ADD CONSTRAINT hero_banners_pkey PRIMARY KEY (id);
ALTER TABLE ONLY public.offers
    ADD CONSTRAINT offers_pkey PRIMARY KEY (id);
ALTER TABLE ONLY public.order_items
    ADD CONSTRAINT order_items_pkey PRIMARY KEY (id);
ALTER TABLE ONLY public.orders
    ADD CONSTRAINT orders_order_number_key UNIQUE (order_number);
ALTER TABLE ONLY public.orders
    ADD CONSTRAINT orders_pkey PRIMARY KEY (id);
ALTER TABLE ONLY public.payments
    ADD CONSTRAINT payments_pkey PRIMARY KEY (id);
ALTER TABLE ONLY public.payments
    ADD CONSTRAINT payments_transaction_id_key UNIQUE (transaction_id);
ALTER TABLE ONLY public.product_images
    ADD CONSTRAINT product_images_pkey PRIMARY KEY (id);
ALTER TABLE ONLY public.product_reviews
    ADD CONSTRAINT product_reviews_pkey PRIMARY KEY (id);
ALTER TABLE ONLY public.product_variants
    ADD CONSTRAINT product_variants_pkey PRIMARY KEY (id);
ALTER TABLE ONLY public.product_variants
    ADD CONSTRAINT product_variants_sku_key UNIQUE (sku);
ALTER TABLE ONLY public.products
    ADD CONSTRAINT products_pkey PRIMARY KEY (id);
ALTER TABLE ONLY public.products
    ADD CONSTRAINT products_sku_key UNIQUE (sku);
ALTER TABLE ONLY public.products
    ADD CONSTRAINT products_slug_key UNIQUE (slug);
ALTER TABLE ONLY public.returns
    ADD CONSTRAINT returns_pkey PRIMARY KEY (id);
ALTER TABLE ONLY public.shipments
    ADD CONSTRAINT shipments_order_id_key UNIQUE (order_id);
ALTER TABLE ONLY public.shipments
    ADD CONSTRAINT shipments_pkey PRIMARY KEY (id);
ALTER TABLE ONLY public.shipments
    ADD CONSTRAINT shipments_tracking_number_key UNIQUE (tracking_number);
ALTER TABLE ONLY public.sub_categories
    ADD CONSTRAINT sub_categories_pkey PRIMARY KEY (id);
ALTER TABLE ONLY public.sub_categories
    ADD CONSTRAINT unique_subcategory_name UNIQUE (category_id, name);
ALTER TABLE ONLY public.users
    ADD CONSTRAINT users_email_key UNIQUE (email);
ALTER TABLE ONLY public.users
    ADD CONSTRAINT users_pkey PRIMARY KEY (id);
ALTER TABLE ONLY public.website_content
    ADD CONSTRAINT website_content_content_key_key UNIQUE (content_key);
ALTER TABLE ONLY public.website_content
    ADD CONSTRAINT website_content_pkey PRIMARY KEY (id);
CREATE INDEX custom_size_requests_customer_created_idx ON public.custom_size_requests USING btree (customer_id, created_at DESC);
CREATE INDEX custom_size_requests_status_created_idx ON public.custom_size_requests USING btree (status, created_at DESC);
CREATE INDEX idx_csr_history_request ON public.custom_size_request_history USING btree (request_id, created_at);
CREATE INDEX idx_hero_banners_display_order ON public.hero_banners USING btree (display_order, id);
CREATE INDEX idx_product_images_product ON public.product_images USING btree (product_id, display_order);
CREATE INDEX idx_product_reviews_product ON public.product_reviews USING btree (product_id, status);
CREATE INDEX idx_product_variants_product ON public.product_variants USING btree (product_id);
CREATE INDEX idx_website_content_published ON public.website_content USING btree (content_key) WHERE (is_published = true);
CREATE UNIQUE INDEX uq_product_reviews_user ON public.product_reviews USING btree (product_id, user_id) WHERE (user_id IS NOT NULL);
CREATE UNIQUE INDEX users_google_id_key ON public.users USING btree (google_id) WHERE (google_id IS NOT NULL);
ALTER TABLE ONLY public.custom_size_request_history
    ADD CONSTRAINT custom_size_request_history_action_by_id_fkey FOREIGN KEY (action_by_id) REFERENCES public.users(id) ON DELETE SET NULL;
ALTER TABLE ONLY public.custom_size_request_history
    ADD CONSTRAINT custom_size_request_history_request_id_fkey FOREIGN KEY (request_id) REFERENCES public.custom_size_requests(id) ON DELETE CASCADE;
ALTER TABLE ONLY public.custom_size_requests
    ADD CONSTRAINT custom_size_requests_customer_id_fkey FOREIGN KEY (customer_id) REFERENCES public.users(id) ON DELETE SET NULL;
ALTER TABLE ONLY public.custom_size_requests
    ADD CONSTRAINT custom_size_requests_order_id_fkey FOREIGN KEY (order_id) REFERENCES public.orders(id) ON DELETE SET NULL;
ALTER TABLE ONLY public.custom_size_requests
    ADD CONSTRAINT custom_size_requests_product_id_fkey FOREIGN KEY (product_id) REFERENCES public.products(id) ON DELETE SET NULL;
ALTER TABLE ONLY public.addresses
    ADD CONSTRAINT fk_address_user FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;
ALTER TABLE ONLY public.offers
    ADD CONSTRAINT fk_offer_product FOREIGN KEY (product_id) REFERENCES public.products(id) ON DELETE CASCADE;
ALTER TABLE ONLY public.orders
    ADD CONSTRAINT fk_order_address FOREIGN KEY (shipping_address_id) REFERENCES public.addresses(id) ON DELETE SET NULL;
ALTER TABLE ONLY public.order_items
    ADD CONSTRAINT fk_order_item_order FOREIGN KEY (order_id) REFERENCES public.orders(id) ON DELETE CASCADE;
ALTER TABLE ONLY public.order_items
    ADD CONSTRAINT fk_order_item_product FOREIGN KEY (product_id) REFERENCES public.products(id) ON DELETE RESTRICT;
ALTER TABLE ONLY public.order_items
    ADD CONSTRAINT fk_order_item_variant FOREIGN KEY (variant_id) REFERENCES public.product_variants(id) ON DELETE SET NULL;
ALTER TABLE ONLY public.orders
    ADD CONSTRAINT fk_order_user FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE RESTRICT;
ALTER TABLE ONLY public.payments
    ADD CONSTRAINT fk_payment_order FOREIGN KEY (order_id) REFERENCES public.orders(id) ON DELETE RESTRICT;
ALTER TABLE ONLY public.products
    ADD CONSTRAINT fk_product_category FOREIGN KEY (category_id) REFERENCES public.categories(id) ON DELETE RESTRICT;
ALTER TABLE ONLY public.product_images
    ADD CONSTRAINT fk_product_image FOREIGN KEY (product_id) REFERENCES public.products(id) ON DELETE CASCADE;
ALTER TABLE ONLY public.products
    ADD CONSTRAINT fk_product_sub_category FOREIGN KEY (sub_category_id) REFERENCES public.sub_categories(id) ON DELETE SET NULL;
ALTER TABLE ONLY public.returns
    ADD CONSTRAINT fk_return_order FOREIGN KEY (order_id) REFERENCES public.orders(id) ON DELETE RESTRICT;
ALTER TABLE ONLY public.returns
    ADD CONSTRAINT fk_return_order_item FOREIGN KEY (order_item_id) REFERENCES public.order_items(id) ON DELETE SET NULL;
ALTER TABLE ONLY public.shipments
    ADD CONSTRAINT fk_shipment_address FOREIGN KEY (shipping_address_id) REFERENCES public.addresses(id) ON DELETE SET NULL;
ALTER TABLE ONLY public.shipments
    ADD CONSTRAINT fk_shipment_order FOREIGN KEY (order_id) REFERENCES public.orders(id) ON DELETE RESTRICT;
ALTER TABLE ONLY public.sub_categories
    ADD CONSTRAINT fk_subcategory_category FOREIGN KEY (category_id) REFERENCES public.categories(id) ON DELETE CASCADE;
ALTER TABLE ONLY public.product_variants
    ADD CONSTRAINT fk_variant_product FOREIGN KEY (product_id) REFERENCES public.products(id) ON DELETE CASCADE;
ALTER TABLE ONLY public.product_reviews
    ADD CONSTRAINT product_reviews_product_id_fkey FOREIGN KEY (product_id) REFERENCES public.products(id) ON DELETE CASCADE;
ALTER TABLE ONLY public.product_reviews
    ADD CONSTRAINT product_reviews_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE SET NULL;
ALTER TABLE ONLY public.website_content
    ADD CONSTRAINT website_content_updated_by_fkey FOREIGN KEY (updated_by) REFERENCES public.users(id) ON DELETE SET NULL;
