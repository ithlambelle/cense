// Created with Claude Code (2026-12-08). The coarse topic sent with an
// unanswered question (penny_unanswered_question_asked): a code, never words.
import { describe, expect, it } from "vitest";

import { EVENTS } from "@/lib/analytics-catalog";

import { QUESTION_TOPICS, questionTopic } from "./question-topic";
import { PENNY_TEST_SET } from "./test-set";

describe("questionTopic", () => {
  it.each([
    ["Why can I only spend $3 today in Cense?", "your_money"],
    ["How are taxes on a part-time job calculated?", "taxes"],
    ["How do Pell Grants work?", "student_loans"],
    ["What is a Roth IRA?", "investing"],
    ["What is an annual fee on a credit card?", "credit"],
    ["How does a CD work?", "banking"],
    ["what is compound interest", "saving"],
    ["How does renters insurance work?", "budgeting"],
    ["when do i get my first paycheck", "work_pay"],
    ["How do mortgage points work?", "other"],
  ])("files %j under %s", (question, topic) => {
    expect(questionTopic(question)).toBe(topic);
  });

  it("gives every unknown question in Penny's test set a topic the event accepts", () => {
    for (const test of PENNY_TEST_SET.filter((t) => t.expect.kind === "unknown")) {
      const topic = questionTopic(test.question);
      expect(QUESTION_TOPICS, test.question).toContain(topic);
      expect(EVENTS.penny_unanswered_question_asked.properties.safeParse({ topic }).success).toBe(true);
    }
  });

  it("is only a code: the event refuses the question's words", () => {
    expect(EVENTS.penny_unanswered_question_asked.properties.safeParse({ topic: "How do mortgage points work?" }).success).toBe(false);
    expect(EVENTS.penny_unanswered_question_asked.properties.safeParse({ topic: "other", question: "x" }).success).toBe(false);
  });
});
