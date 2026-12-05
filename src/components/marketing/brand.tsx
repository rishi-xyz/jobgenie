export const MarketingBrands = () => {
  return (
    <section className="bg-muted/50 py-12">
      <div className="container mx-auto px-4 sm:px-6 lg:px-8">
        <p className="mb-6 text-center text-sm font-medium text-muted-foreground">
          TRUSTED BY PROFESSIONALS FROM
        </p>
        <div className="flex flex-wrap justify-center gap-8 opacity-70 md:gap-16">
          {["Google", "Microsoft", "Amazon", "Apple", "Meta"].map((brand) => (
            <div key={brand} className="flex items-center">
              <span className="text-xl font-bold">{brand}</span>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
};
