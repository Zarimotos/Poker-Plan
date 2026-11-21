namespace PlanningPoker.Api.Contracts;

public record RegisterRequest(
    string DisplayName,
    string Email,
    string Password);