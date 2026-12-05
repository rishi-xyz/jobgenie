import { testimonials } from "@/lib/testimonials";
import { Star } from "lucide-react";

export const MarketingTestimonials = () => {
  return (
    <section id="testimonials" className="py-20 md:py-32">
      <div className="container mx-auto px-4 sm:px-6 lg:px-8">
        <div className="mx-auto mb-16 max-w-3xl text-center">
          <h2 className="mb-4 text-3xl font-bold md:text-4xl">What Our Users Say</h2>
          <p className="text-xl text-muted-foreground">
            Join thousands of professionals who have advanced their careers with JobGenie.
          </p>
        </div>

        <div className="grid gap-8 md:grid-cols-3">
          {testimonials.map((testimonial, index) => (
            <div
              key={testimonial.name}
              className="rounded-xl border border-border bg-card p-6 shadow-sm transition-all duration-300 duration-700 animate-in fade-in hover:shadow-md"
              style={{ animationDelay: `${index * 100}ms` }}
            >
              <div className="mb-4 flex items-center">
                <div>
                  <h4 className="font-semibold">{testimonial.name}</h4>
                  <p className="text-sm text-muted-foreground">{testimonial.role}</p>
                </div>
              </div>
              <div className="mb-4 flex">
                {Array.from({ length: 5 }).map((_, i) => (
                  <Star
                    key={i}
                    className={`h-4 w-4 ${i < testimonial.rating ? "fill-yellow-400 text-yellow-400" : "text-muted"}`}
                  />
                ))}
              </div>
              <p className="text-muted-foreground">{testimonial.content}</p>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
};
