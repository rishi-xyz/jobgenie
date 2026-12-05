"use client";

import { useEffect, useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { format, parse } from "date-fns";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Card, CardContent, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { entrySchema, type EntryInput } from "@/lib/schema";
import { Sparkles, PlusCircle, X, Loader2 } from "lucide-react";
import { improveWithAI } from "@/actions/resume";
import { toast } from "sonner";
import useFetch from "@/hooks/use-fetch";
import { unwrapAiResult } from "@/lib/ai-result";

const formatDisplayDate = (dateString: string) => {
  if (!dateString) return "";
  try {
    // First try to parse as yyyy-MM
    const date = parse(dateString, "yyyy-MM", new Date());
    return format(date, "MMM yyyy");
  } catch (error) {
    try {
      // If that fails, try to parse as a regular date
      const date = new Date(dateString);
      if (isNaN(date.getTime())) {
        console.error("Invalid date:", dateString);
        return dateString;
      }
      return format(date, "MMM yyyy");
    } catch (error) {
      console.error("Error formatting date:", error);
      return dateString;
    }
    console.error("Error parsing date", error);
  }
};

export const EntryForm = ({
  type,
  entries,
  onChange,
}: {
  type: string;
  // EntryInput, not EntryOutput: entrySchema defaults `current` to false, so
  // the value a form holds has it optional. These two shapes were previously
  // spelled out inline, twice, and had drifted from the schema.
  entries: EntryInput[];
  onChange: (entries: EntryInput[]) => void;
}) => {
  const [isAdding, setIsAdding] = useState(false);

  const {
    register,
    handleSubmit: handleValidation,
    formState: { errors },
    reset,
    watch,
    setValue,
  } = useForm({
    resolver: zodResolver(entrySchema),
    defaultValues: {
      title: "",
      organization: "",
      startDate: "",
      endDate: "",
      description: "",
      current: false,
    },
  });

  const current = watch("current");

  const handleAdd = handleValidation((data) => {
    try {
      const formattedEntry = {
        ...data,
        startDate: data.startDate ? formatDisplayDate(data.startDate) : "",
        endDate: data.current ? "" : data.endDate ? formatDisplayDate(data.endDate) : "",
      };

      onChange([...entries, formattedEntry]);
      reset();
      setIsAdding(false);
    } catch (error) {
      console.error("Error adding entry:", error);
      toast.error("Failed to add entry. Please try again.");
    }
  });

  const handleDelete = (index: number) => {
    const newEntries = entries.filter((_, i) => i !== index);
    onChange(newEntries);
  };

  const {
    loading: isImproving,
    fn: improveWithAIFn,
    data: improvedContent,
    error: improveError,
  } = useFetch(improveWithAI);

  // improveWithAI now returns a structured result rather than a bare string:
  // the rewritten text plus why it changed and which metrics are missing.
  useEffect(() => {
    if (improvedContent && !isImproving) {
      const improved = unwrapAiResult(improvedContent, {
        fallback: "Failed to improve description",
      });

      if (improved) {
        setValue("description", improved.improved);

        // Surfacing the missing metrics is the point of asking for them: the
        // model is instructed not to invent numbers, so it reports what would
        // strengthen the entry and the user supplies the real figure.
        toast.success(
          improved.missingMetrics.length > 0
            ? `Improved. Consider adding: ${improved.missingMetrics.join(", ")}`
            : "Description improved successfully!",
        );
      }
    }
    if (improveError) {
      toast.error(improveError.message || "Failed to improve description");
    }
  }, [improvedContent, improveError, isImproving, setValue]);

  // Replace handleImproveDescription with this
  const handleImproveDescription = async () => {
    const description = watch("description");
    if (!description) {
      toast.error("Please enter a description first");
      return;
    }

    await improveWithAIFn({
      current: description,
      type: type.toLowerCase(), // 'experience', 'education', or 'project'
    });
  };

  return (
    <div className="space-y-4">
      <div className="space-y-4">
        {entries.map((item, index) => (
          <Card key={index}>
            <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
              <CardTitle className="text-sm font-medium">
                {item.title} @ {item.organization}
              </CardTitle>
              <Button
                variant="outline"
                size="icon"
                type="button"
                onClick={() => handleDelete(index)}
              >
                <X className="h-4 w-4" />
              </Button>
            </CardHeader>
            <CardContent>
              <p className="text-sm text-muted-foreground">
                {item.current
                  ? `${item.startDate} - Present`
                  : `${item.startDate} - ${item.endDate}`}
              </p>
              <p className="mt-2 text-sm whitespace-pre-wrap">{item.description}</p>
            </CardContent>
          </Card>
        ))}
      </div>

      {isAdding && (
        <Card>
          <CardHeader>
            <CardTitle>Add {type}</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2">
                <Input placeholder="Title/Position" {...register("title")} />
                {errors.title && <p className="text-sm text-red-500">{errors.title.message}</p>}
              </div>
              <div className="space-y-2">
                <Input placeholder="Organization/Company" {...register("organization")} />
                {errors.organization && (
                  <p className="text-sm text-red-500">{errors.organization.message}</p>
                )}
              </div>
            </div>

            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2">
                <Input type="month" {...register("startDate")} />
                {errors.startDate && (
                  <p className="text-sm text-red-500">{errors.startDate.message}</p>
                )}
              </div>
              <div className="space-y-2">
                <Input type="month" {...register("endDate")} disabled={current} />
                {errors.endDate && <p className="text-sm text-red-500">{errors.endDate.message}</p>}
              </div>
            </div>

            <div className="flex items-center space-x-2">
              <input
                type="checkbox"
                id="current"
                {...register("current")}
                onChange={(e) => {
                  setValue("current", e.target.checked);
                  if (e.target.checked) {
                    setValue("endDate", "");
                  }
                }}
              />
              <label htmlFor="current">Current {type}</label>
            </div>

            <div className="space-y-2">
              <Textarea
                placeholder={`Description of your ${type.toLowerCase()}`}
                className="h-32"
                {...register("description")}
              />
              {errors.description && (
                <p className="text-sm text-red-500">{errors.description.message}</p>
              )}
            </div>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={handleImproveDescription}
              disabled={isImproving || !watch("description")}
            >
              {isImproving ? (
                <>
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  Improving...
                </>
              ) : (
                <>
                  <Sparkles className="mr-2 h-4 w-4" />
                  Improve with AI
                </>
              )}
            </Button>
          </CardContent>
          <CardFooter className="flex justify-end space-x-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                reset();
                setIsAdding(false);
              }}
            >
              Cancel
            </Button>
            <Button type="button" onClick={handleAdd}>
              <PlusCircle className="mr-2 h-4 w-4" />
              Add Entry
            </Button>
          </CardFooter>
        </Card>
      )}

      {!isAdding && (
        <Button className="w-full" variant="outline" onClick={() => setIsAdding(true)}>
          <PlusCircle className="mr-2 h-4 w-4" />
          Add {type}
        </Button>
      )}
    </div>
  );
};
