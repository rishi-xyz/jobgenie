export const MarketingWorking = () => {
  return (
    <section className="bg-muted/30 py-20 md:py-32">
      <div className="container mx-auto px-4 sm:px-6 lg:px-8">
        <div className="mx-auto mb-16 max-w-3xl text-center">
          <h2 className="mb-4 text-3xl font-bold md:text-4xl">How JobGenie Works</h2>
          <p className="text-xl text-muted-foreground">
            Our AI-powered platform analyzes your skills, experience, and goals to provide
            personalized career guidance.
          </p>
        </div>

        <div className="relative grid gap-8 md:grid-cols-3">
          {[
            {
              step: "1",
              title: "Create Your Profile",
              description: "Input your skills, experience, and career goals to get started.",
            },
            {
              step: "2",
              title: "Get AI Analysis",
              description:
                "Our AI analyzes your profile and provides personalized recommendations.",
            },
            {
              step: "3",
              title: "Advance Your Career",
              description: "Use our tools and guidance to achieve your professional goals.",
            },
          ].map((item, index) => (
            <div
              key={item.step}
              className="flex flex-col items-center text-center duration-700 animate-in fade-in"
              style={{ animationDelay: `${index * 200}ms` }}
            >
              <div className="relative mb-6 flex h-16 w-16 items-center justify-center rounded-full bg-primary/10">
                <span className="text-xl font-bold text-primary">{item.step}</span>
                <div
                  className="absolute inset-0 animate-ping rounded-full border-2 border-primary/30 opacity-75"
                  style={{ animationDuration: "3s" }}
                />
              </div>
              <h3 className="mb-2 text-xl font-semibold">{item.title}</h3>
              <p className="text-muted-foreground">{item.description}</p>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
};
